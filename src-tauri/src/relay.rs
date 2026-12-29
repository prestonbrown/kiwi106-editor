//! Passes another device's MIDI clock to the synth: the Rust side of `src/lib/midi/clock.ts`,
//! which the browser version runs. Both are tested against `src/lib/midi/clock-cases.json`, so
//! a change to the rule is made in both.
//!
//! A clock tick says how fast, not where the beat is. The relay finds the source's beat from a
//! Start or a kick drum. The Kiwi's arpeggiator keeps its own tick count, which nothing resets
//! and which slips whenever a sound loads, so the relay listens to the arp notes the Kiwi
//! reports on its MIDI Out and holds ticks back until those notes fall on the source's beat.

use std::collections::VecDeque;

use serde::Serialize;

const TICK: u8 = 0xf8;
const START: u8 = 0xfa;
const CONTINUE: u8 = 0xfb;
const STOP: u8 = 0xfc;
pub const TICKS_PER_BEAT: i64 = 24;
const KICK: u8 = 36;
/// With no Start message or kick drum to go by, begin after this many ticks.
const GIVE_UP_TICKS: i64 = 8 * TICKS_PER_BEAT;
/// A silence this long means the source stopped and has to be lined up again.
const LOST_MS: f64 = 500.0;
/// A note leaves the Kiwi this long after the tick that caused it.
const NOTE_DELAY_MS: f64 = 5.0;
/// Notes in a row that must be off by the same amount before ticks are held back.
const AGREEING_NOTES: u32 = 2;
/// Tick times kept, which is two beats of them.
const KEPT: usize = 2 * TICKS_PER_BEAT as usize + 1;

/// Where the relay sends what it passes on, one message at a time.
pub struct ClockRelay<S: FnMut(&[u8])> {
    pub running: bool,
    /// Ticks passed on since the start; 0 is the first beat.
    pub count: i64,
    times: VecDeque<f64>,
    waited: i64,
    start_on_next_tick: bool,
    hold: i64,
    last_late: i64,
    agreeing: u32,
    send: S,
}

impl<S: FnMut(&[u8])> ClockRelay<S> {
    pub fn new(send: S) -> Self {
        ClockRelay {
            running: false,
            count: 0,
            times: VecDeque::with_capacity(KEPT + 1),
            waited: 0,
            start_on_next_tick: false,
            hold: 0,
            last_late: 0,
            agreeing: 0,
            send,
        }
    }

    /// One message from the source, with its arrival time in ms.
    pub fn handle(&mut self, bytes: &[u8], at: f64) {
        match *bytes {
            [TICK, ..] => self.tick(at),
            [START | CONTINUE, ..] => {
                self.running = false;
                self.start_on_next_tick = true;
            }
            // The source may keep ticking while stopped. Ticks still pass, so an arpeggio can
            // be played on its own.
            [STOP, ..] => (self.send)(&[STOP]),
            [status, KICK, velocity, ..]
                if !self.running && status & 0xf0 == 0x90 && velocity > 0 =>
            {
                self.kick(at)
            }
            _ => {}
        }
    }

    /// An arpeggio note reported by the synth, playing one step every `step_ticks` ticks.
    pub fn arp_note(&mut self, at: f64, step_ticks: u32) {
        let Some((before, last)) = self.last_two() else {
            return;
        };
        if !self.running || self.hold > 0 || step_ticks == 0 {
            return;
        }
        // Two ticks that arrived together give no tick length to count by.
        if last <= before {
            self.agreeing = 0;
            return;
        }
        let step = i64::from(step_ticks);
        // Halves round up, as they do in the browser.
        let ticks_since = ((at - NOTE_DELAY_MS - last) / (last - before) + 0.5).floor() as i64;
        let late = self.count.saturating_add(ticks_since).rem_euclid(step);
        self.agreeing = if late == self.last_late {
            self.agreeing + 1
        } else {
            1
        };
        self.last_late = late;
        if late == 0 || self.agreeing < AGREEING_NOTES {
            return;
        }
        self.hold = step - late;
        self.agreeing = 0;
    }

    /// Beats per minute over the last two beats, or None before one has passed.
    pub fn bpm(&self) -> Option<f64> {
        let (first, last) = (self.times.front()?, self.times.back()?);
        let ticks = self.times.len() - 1;
        (self.times.len() > TICKS_PER_BEAT as usize)
            .then(|| 60000.0 * ticks as f64 / TICKS_PER_BEAT as f64 / (last - first))
    }

    /// When the latest tick arrived.
    pub fn last_tick(&self) -> Option<f64> {
        self.times.back().copied()
    }

    /// Whether the latest tick turned the beat light on or off, or None if it did neither.
    pub fn beat_edge(&self) -> Option<bool> {
        let step = self.count % TICKS_PER_BEAT;
        (self.running && (step == 0 || step == TICKS_PER_BEAT / 2)).then_some(step == 0)
    }

    fn last_two(&self) -> Option<(f64, f64)> {
        let n = self.times.len();
        (n >= 2).then(|| (self.times[n - 2], self.times[n - 1]))
    }

    fn tick(&mut self, at: f64) {
        if self.last_tick().is_some_and(|last| at - last > LOST_MS) {
            self.running = false;
            self.waited = 0;
            self.times.clear();
        }
        self.times.push_back(at);
        if self.times.len() > KEPT {
            self.times.pop_front();
        }
        if self.running {
            self.count += 1;
            if self.hold > 0 {
                self.hold -= 1;
            } else {
                (self.send)(&[TICK]);
            }
            return;
        }
        self.waited += 1;
        if self.start_on_next_tick || self.waited >= GIVE_UP_TICKS {
            self.begin();
        }
    }

    /// The kick belongs to whichever tick is nearer: the one just gone, or the one about to come.
    fn kick(&mut self, at: f64) {
        let Some((before, last)) = self.last_two() else {
            return;
        };
        if at - last < (last - before) / 2.0 {
            self.begin();
        } else {
            self.start_on_next_tick = true;
        }
    }

    fn begin(&mut self) {
        self.running = true;
        self.start_on_next_tick = false;
        self.waited = 0;
        self.count = 0;
        self.hold = 0;
        self.agreeing = 0;
        (self.send)(&[START]);
        (self.send)(&[TICK]);
    }
}

/// What the page shows of the clock.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize)]
pub struct ClockState {
    pub bpm: Option<f64>,
    /// The synth is being clocked from the source's beat.
    pub running: bool,
    /// On for the first half of each beat.
    pub beat: bool,
}

impl ClockState {
    /// Whether the page would show the two alike: it shows the tempo in whole numbers.
    pub fn looks_like(&self, other: &ClockState) -> bool {
        (self.running, self.beat, self.bpm.map(f64::round))
            == (other.running, other.beat, other.bpm.map(f64::round))
    }
}

/// A source that has sent no tick for this long shows no tempo.
const STALE_MS: f64 = 500.0;

/// A relay between its two inputs, the clock source and the synth.
pub struct Follower<S: FnMut(&[u8])> {
    relay: ClockRelay<S>,
    /// Ticks in each arpeggio step, or 0 while there is no arpeggio to line up.
    pub arp_step: u32,
    beat: bool,
}

impl<S: FnMut(&[u8])> Follower<S> {
    pub fn new(send: S, arp_step: u32) -> Self {
        Follower {
            relay: ClockRelay::new(send),
            arp_step,
            beat: false,
        }
    }

    /// One message from the clock source. True when it turned the beat light on or off.
    pub fn source(&mut self, bytes: &[u8], at: f64) -> bool {
        self.relay.handle(bytes, at);
        match self.relay.beat_edge() {
            Some(beat) if bytes.first() == Some(&TICK) && beat != self.beat => {
                self.beat = beat;
                true
            }
            _ => false,
        }
    }

    /// One message from the synth. Its notes are the arpeggio's steps.
    pub fn synth(&mut self, bytes: &[u8], at: f64) {
        if matches!(*bytes, [status, _, velocity, ..] if status & 0xf0 == 0x90 && velocity > 0) {
            self.relay.arp_note(at, self.arp_step);
        }
    }

    pub fn state(&self, now: f64) -> ClockState {
        let fresh = self
            .relay
            .last_tick()
            .is_some_and(|last| now - last < STALE_MS);
        let bpm = self.relay.bpm().filter(|_| fresh);
        let running = self.relay.running && bpm.is_some();
        ClockState {
            bpm,
            running,
            beat: self.beat && running,
        }
    }
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;
    use std::rc::Rc;

    use serde_json::Value;

    use super::{ClockRelay, ClockState, Follower};

    type Sink = Box<dyn FnMut(&[u8])>;

    struct Run {
        relay: ClockRelay<Sink>,
        sent: Rc<RefCell<Vec<u8>>>,
        now: f64,
        tick_ms: f64,
    }

    impl Run {
        fn new(tick_ms: f64) -> Run {
            let sent = Rc::new(RefCell::new(Vec::new()));
            let out = sent.clone();
            Run {
                relay: ClockRelay::new(Box::new(move |b: &[u8]| out.borrow_mut().extend(b))),
                sent,
                now: 1000.0,
                tick_ms,
            }
        }

        fn tick(&mut self, ms: f64) {
            self.now += ms;
            self.relay.handle(&[0xf8], self.now);
        }

        /// An arpeggiator that steps on every `step`th tick it is sent, starting from whatever
        /// count it holds. Returns where each note fell, in ticks after the beat.
        fn arpeggiate(&mut self, arp: &Value) -> Vec<i64> {
            let step = arp["step"].as_u64().unwrap_or(6) as u32;
            let lose = arp["lose"].as_u64();
            let mut heard = arp["from"].as_u64().unwrap();
            let mut landed = Vec::new();
            for i in 0..arp["ticks"].as_u64().unwrap() {
                self.sent.borrow_mut().clear();
                self.tick(self.tick_ms);
                if Some(i) == lose || !self.sent.borrow().contains(&0xf8) {
                    continue;
                }
                heard += 1;
                if heard.is_multiple_of(u64::from(step)) {
                    landed.push(self.relay.count % i64::from(step));
                    self.relay.arp_note(self.now + 5.0, step);
                }
            }
            landed
        }

        fn step(&mut self, s: &Value, at: &str) {
            let number = |key: &str| s[key].as_f64();
            for (key, value) in s.as_object().unwrap() {
                match key.as_str() {
                    // Read along with the key they qualify.
                    "ms" | "tempo" | "after" => {}
                    "ticks" => {
                        let ms = number("tempo")
                            .map(|bpm| 60000.0 / 24.0 / bpm)
                            .or(number("ms"))
                            .unwrap_or(self.tick_ms);
                        for _ in 0..value.as_u64().unwrap() {
                            self.tick(ms);
                        }
                    }
                    "wait" => self.now += value.as_f64().unwrap(),
                    "in" => {
                        let bytes: Vec<u8> = serde_json::from_value(value.clone()).unwrap();
                        let when = self.now + number("after").unwrap_or(0.0);
                        self.relay.handle(&bytes, when);
                    }
                    "note" => {
                        let when = self.now + value["after"].as_f64().unwrap();
                        self.relay
                            .arp_note(when, value["step"].as_u64().unwrap() as u32);
                    }
                    "arp" => {
                        let landed = self.arpeggiate(value);
                        let want: Vec<i64> =
                            serde_json::from_value(value["landed"].clone()).unwrap();
                        assert_eq!(landed, want, "{at}");
                    }
                    "clear" => self.sent.borrow_mut().clear(),
                    "sent" => {
                        let want: Vec<u8> = serde_json::from_value(value.clone()).unwrap();
                        assert_eq!(std::mem::take(&mut *self.sent.borrow_mut()), want, "{at}");
                    }
                    "count" => assert_eq!(Some(self.relay.count), value.as_i64(), "{at}"),
                    "running" => assert_eq!(Some(self.relay.running), value.as_bool(), "{at}"),
                    "bpm" => match (self.relay.bpm(), value.as_f64()) {
                        (Some(got), Some(want)) => {
                            assert!((got - want).abs() < 0.05, "{at}: {got} is not {want}")
                        }
                        (got, want) => assert_eq!(got, want, "{at}"),
                    },
                    "beat" => assert_eq!(self.relay.beat_edge(), value.as_bool(), "{at}"),
                    other => panic!("{at}: unknown key {other}"),
                }
            }
        }
    }

    /// A follower sending into a list, with 24 ticks a beat at 20 ms from time 0.
    fn following(arp_step: u32) -> (Follower<Sink>, Rc<RefCell<Vec<u8>>>) {
        let sent = Rc::new(RefCell::new(Vec::new()));
        let out = sent.clone();
        let send: Sink = Box::new(move |b: &[u8]| out.borrow_mut().extend(b));
        (Follower::new(send, arp_step), sent)
    }

    #[test]
    fn shows_the_tempo_and_the_beat_while_the_source_ticks() {
        let (mut follower, _) = following(0);
        follower.source(&[0xfa], 0.0);
        let edges: Vec<i32> = (0..48)
            .filter(|&i| follower.source(&[0xf8], f64::from(i) * 20.0))
            .collect();
        // The first tick is the beat.
        assert_eq!(edges, [0, 12, 24, 36]);
        let state = follower.state(47.0 * 20.0 + 499.0);
        assert_eq!(state.bpm, Some(125.0));
        assert!(state.running && !state.beat);
        assert_eq!(follower.state(47.0 * 20.0 + 500.0), ClockState::default());
    }

    /// The synth plays a note on every sixth tick, two ticks after the beat. Returns how many
    /// of the next ticks are passed on.
    fn passed_after_late_notes(arp_step: u32, note: &[u8]) -> usize {
        let (mut follower, sent) = following(arp_step);
        follower.source(&[0xfa], 0.0);
        // The second note is the one that starts the holding.
        for i in 0..9 {
            follower.source(&[0xf8], f64::from(i) * 20.0);
            if i % 6 == 2 {
                follower.synth(note, f64::from(i) * 20.0 + 5.0);
            }
        }
        sent.borrow_mut().clear();
        for i in 9..19 {
            follower.source(&[0xf8], f64::from(i) * 20.0);
        }
        let ticks = sent.borrow().len();
        ticks
    }

    #[test]
    fn only_the_arpeggios_notes_hold_ticks_back() {
        assert_eq!(passed_after_late_notes(6, &[0x92, 60, 100]), 6);
        // No arpeggio, a note released either way, and a controller.
        assert_eq!(passed_after_late_notes(0, &[0x92, 60, 100]), 10);
        assert_eq!(passed_after_late_notes(6, &[0x92, 60, 0]), 10);
        assert_eq!(passed_after_late_notes(6, &[0x82, 60, 100]), 10);
        assert_eq!(passed_after_late_notes(6, &[0xb2, 60, 100]), 10);
    }

    #[test]
    fn behaves_as_the_browser_relay_does() {
        let shared: Value =
            serde_json::from_str(include_str!("../../src/lib/midi/clock-cases.json")).unwrap();
        let tick_ms = shared["tickMs"].as_f64().unwrap();
        let mut failed = Vec::new();
        for case in shared["cases"].as_array().unwrap() {
            let name = case["name"].as_str().unwrap();
            let steps = case["steps"].as_array().unwrap();
            let passed = std::panic::catch_unwind(|| {
                let mut run = Run::new(tick_ms);
                for (i, s) in steps.iter().enumerate() {
                    run.step(s, &format!("{name}, step {i}"));
                }
            });
            if passed.is_err() {
                failed.push(name);
            }
        }
        assert!(failed.is_empty(), "failed: {failed:#?}");
    }
}
