//! Whether the window may close. The page holds the only copy of the synth's edit buffers while it
//! reads names, so a close request then waits for the page to put them back.

use std::time::{Duration, Instant};

/// How long the page gets to make closing safe. A name read's restore against a silent synth
/// takes about 13 s at most.
pub const LIMIT: Duration = Duration::from_secs(15);
/// After the page asks to stay open, a second request within this closes.
pub const INSIST: Duration = Duration::from_secs(30);

#[derive(Debug, PartialEq)]
pub enum Answer {
    Close,
    /// Keep the window and ask the page to make closing safe.
    Ask,
    /// Keep the window; the page has been asked.
    Wait,
}

#[derive(Default)]
pub struct CloseGate {
    held: bool,
    asked: Option<Instant>,
    refused: Option<Instant>,
}

impl CloseGate {
    /// The page says whether closing would lose something. True if a waiting window may now close.
    pub fn hold(&mut self, held: bool) -> bool {
        self.held = held;
        if held {
            return false;
        }
        self.refused = None;
        self.asked.take().is_some()
    }

    /// The user asked to close the window.
    pub fn request(&mut self, now: Instant) -> Answer {
        if !self.held {
            return Answer::Close;
        }
        if let Some(asked) = self.asked {
            return if now - asked >= LIMIT {
                Answer::Close
            } else {
                Answer::Wait
            };
        }
        if self.refused.is_some_and(|at| now - at < INSIST) {
            return Answer::Close;
        }
        self.asked = Some(now);
        Answer::Ask
    }

    /// The page could not make closing safe and has said so to the user.
    pub fn keep_open(&mut self, now: Instant) {
        if self.asked.take().is_some() {
            self.refused = Some(now);
        }
    }

    /// The page has not answered in time.
    pub fn expired(&self, now: Instant) -> bool {
        self.asked.is_some_and(|asked| now - asked >= LIMIT)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn held() -> (CloseGate, Instant) {
        let mut gate = CloseGate::default();
        gate.hold(true);
        (gate, Instant::now())
    }

    #[test]
    fn closes_at_once_with_nothing_to_lose() {
        let mut gate = CloseGate::default();
        assert_eq!(gate.request(Instant::now()), Answer::Close);
        assert!(!gate.hold(false));
    }

    #[test]
    fn asks_once_and_closes_when_the_page_is_done() {
        let (mut gate, now) = held();
        assert_eq!(gate.request(now), Answer::Ask);
        assert_eq!(gate.request(now + Duration::from_secs(1)), Answer::Wait);
        assert!(gate.hold(false));
    }

    #[test]
    fn closes_when_the_page_does_not_answer_in_time() {
        let (mut gate, now) = held();
        gate.request(now);
        assert!(!gate.expired(now + LIMIT - Duration::from_millis(1)));
        assert!(gate.expired(now + LIMIT));
        assert_eq!(gate.request(now + LIMIT), Answer::Close);
    }

    #[test]
    fn a_refusal_stops_the_clock_and_a_second_request_closes() {
        let (mut gate, now) = held();
        gate.request(now);
        gate.keep_open(now);
        assert!(!gate.expired(now + LIMIT));
        assert_eq!(gate.request(now + Duration::from_secs(1)), Answer::Close);
    }

    #[test]
    fn a_refusal_wears_off() {
        let (mut gate, now) = held();
        gate.request(now);
        gate.keep_open(now);
        assert_eq!(gate.request(now + INSIST), Answer::Ask);
    }

    #[test]
    fn a_refusal_does_not_outlive_what_was_at_stake() {
        let (mut gate, now) = held();
        gate.request(now);
        gate.keep_open(now);
        gate.hold(false);
        gate.hold(true);
        assert_eq!(gate.request(now), Answer::Ask);
    }
}
