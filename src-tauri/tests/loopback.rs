//! Messages through real ALSA ports. Every port is virtual, made here under a name unique to
//! the run, and the port filter keeps everything else out of reach.

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{channel, Receiver};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use kiwi106_editor_lib::clock::now_ms;
use kiwi106_editor_lib::midi::{Connections, Incoming, GONE, INPUT_GONE, MAX_INPUTS};
use kiwi106_editor_lib::relay::ClockState;
use midir::os::unix::{VirtualInput, VirtualOutput};
use midir::{Ignore, MidiInput, MidiInputConnection, MidiOutput, MidiOutputConnection};

const WAIT: Duration = Duration::from_secs(10);
/// Events sent before waiting for them. The sequencer holds about 200 for a reader and drops
/// the rest, and a long dump takes several of those places.
const BATCH: usize = 50;

/// Each test takes several of the sequencer clients, of which the whole system has few, so
/// they run one at a time.
fn turn() -> MutexGuard<'static, ()> {
    static TURN: Mutex<()> = Mutex::new(());
    TURN.lock().unwrap_or_else(|failed| failed.into_inner())
}

fn unique() -> String {
    static N: AtomicU32 = AtomicU32::new(0);
    let nanos = std::time::SystemTime::UNIX_EPOCH
        .elapsed()
        .unwrap()
        .as_nanos();
    format!(
        "k106test-{}-{}-{nanos}",
        std::process::id(),
        N.fetch_add(1, Ordering::Relaxed)
    )
}

/// A virtual device that sends, opened by the code under test.
fn incoming() -> (MidiOutputConnection, Connections, Receiver<Incoming>) {
    let name = unique();
    let device = MidiOutput::new(&name)
        .expect("ALSA sequencer")
        .create_virtual(&format!("{name} out"))
        .expect("virtual port");
    let mut connections = Connections::new(Some(name.clone())).expect("ALSA sequencer");
    let ports = connections.list();
    assert_eq!(ports.inputs.len(), 1, "{ports:?}");
    let (tx, rx) = channel();
    connections
        .open_input(&ports.inputs[0].id, true, move |m| tx.send(m).unwrap())
        .unwrap();
    (device, connections, rx)
}

/// A virtual device that receives, opened by the code under test.
fn outgoing() -> (MidiInputConnection<()>, Connections, u32, Receiver<Vec<u8>>) {
    let name = unique();
    let mut input = MidiInput::new(&name).expect("ALSA sequencer");
    input.ignore(Ignore::None);
    let (tx, rx) = channel();
    let device = input
        .create_virtual(
            &format!("{name} in"),
            move |_, bytes, _| tx.send(bytes.to_vec()).unwrap(),
            (),
        )
        .expect("virtual port");
    let mut connections = Connections::new(Some(name.clone())).expect("ALSA sequencer");
    let ports = connections.list();
    assert_eq!(ports.outputs.len(), 1, "{ports:?}");
    let handle = connections.open_output(&ports.outputs[0].id).unwrap();
    (device, connections, handle, rx)
}

fn sysex(len: usize) -> Vec<u8> {
    let mut m: Vec<u8> = (0..len).map(|i| (i % 128) as u8).collect();
    m[0] = 0xf0;
    m[len - 1] = 0xf7;
    m
}

fn next(rx: &Receiver<Incoming>) -> Incoming {
    rx.recv_timeout(WAIT).expect("a message")
}

#[test]
fn receives_short_messages_with_their_arrival_time() {
    let _turn = turn();
    let (mut device, _connections, rx) = incoming();
    let before = now_ms();
    device.send(&[0x90, 60, 100]).unwrap();
    let got = next(&rx);
    assert_eq!(got.data, [0x90, 60, 100]);
    assert!(
        got.at >= before && got.at <= now_ms(),
        "{} not after {before}",
        got.at
    );
}

#[test]
fn receives_clock_transport_and_active_sensing() {
    let _turn = turn();
    let (mut device, _connections, rx) = incoming();
    for b in [0xf8, 0xfa, 0xfb, 0xfc, 0xfe] {
        device.send(&[b]).unwrap();
        assert_eq!(next(&rx).data, [b]);
    }
}

#[test]
fn receives_patch_and_sequence_dumps_whole() {
    let _turn = turn();
    let (mut device, _connections, rx) = incoming();
    // A patch dump and a sequence dump.
    for len in [139, 1700] {
        let dump = sysex(len);
        device.send(&dump).unwrap();
        let got = rx
            .recv_timeout(WAIT)
            .unwrap_or_else(|_| panic!("no {len}-byte dump"));
        assert_eq!(got.data, dump);
    }
}

#[test]
fn receives_200_messages_in_order() {
    let _turn = turn();
    let (mut device, _connections, rx) = incoming();
    let sent: Vec<Vec<u8>> = (0..200u32)
        .map(|i| vec![0xb0, (i / 128) as u8, (i % 128) as u8])
        .collect();
    let mut got = Vec::new();
    for batch in sent.chunks(BATCH) {
        for m in batch {
            device.send(m).unwrap();
        }
        got.extend(batch.iter().map(|_| next(&rx).data));
    }
    assert_eq!(got, sent);
}

#[test]
fn sends_in_order_including_dumps_and_clock() {
    let _turn = turn();
    let (_device, mut connections, handle, rx) = outgoing();
    let mut sent = vec![sysex(139), vec![0xfa], sysex(1700)];
    sent.extend((0..200u32).map(|i| vec![0xb0, (i / 128) as u8, (i % 128) as u8]));
    sent.push(vec![0xf8]);
    let mut got = Vec::new();
    for batch in sent.chunks(BATCH) {
        for m in batch {
            connections.send(handle, m).unwrap();
        }
        got.extend(
            batch
                .iter()
                .map(|_| rx.recv_timeout(WAIT).expect("a message")),
        );
    }
    assert_eq!(got, sent);
}

#[test]
fn sends_every_message_of_a_buffer_holding_several() {
    let _turn = turn();
    let (_device, mut connections, handle, rx) = outgoing();
    connections
        .send(handle, &[0x90, 60, 100, 0x80, 60, 0])
        .unwrap();
    assert_eq!(rx.recv_timeout(WAIT).unwrap(), [0x90, 60, 100]);
    assert_eq!(rx.recv_timeout(WAIT).unwrap(), [0x80, 60, 0]);
}

#[test]
fn refuses_what_cannot_be_sent() {
    let _turn = turn();
    let (_device, mut connections, handle, _rx) = outgoing();
    assert!(connections.send(handle, &[0xf0, 1, 2]).is_err());
    connections.close(handle);
    assert!(connections.send(handle, &[0xf8]).is_err());
}

#[test]
fn will_not_open_a_port_outside_the_filter() {
    let _turn = turn();
    let name = unique();
    let _device = MidiOutput::new(&name)
        .unwrap()
        .create_virtual(&format!("{name} out"))
        .unwrap();
    let id = Connections::new(Some(name.clone())).unwrap().list().inputs[0]
        .id
        .clone();
    let mut other = Connections::new(Some(unique())).unwrap();
    assert!(other.list().inputs.is_empty());
    assert!(other.open_input(&id, true, |_| {}).is_err());
}

/// The kernel hands a long dump over in pieces, and a clock tick can fall between two of them.
#[cfg(target_os = "linux")]
#[test]
fn a_clock_tick_inside_a_dump_arrives_on_its_own() {
    let _turn = turn();
    use alsa::seq::{Event, EventType, PortCap, PortType, Seq};

    let name = unique();
    let seq = Seq::open(None, None, false).unwrap();
    seq.set_client_name(&std::ffi::CString::new(name.clone()).unwrap())
        .unwrap();
    let source = seq
        .create_simple_port(
            &std::ffi::CString::new(format!("{name} out")).unwrap(),
            PortCap::READ | PortCap::SUBS_READ,
            PortType::MIDI_GENERIC | PortType::APPLICATION,
        )
        .unwrap();
    let mut connections = Connections::new(Some(name)).unwrap();
    let ports = connections.list();
    assert_eq!(ports.inputs.len(), 1, "{ports:?}");
    let (tx, rx) = channel();
    let id = ports.inputs[0].id.clone();
    connections
        .open_input(&id, true, move |m| tx.send(m).unwrap())
        .unwrap();

    let emit = |mut ev: Event| {
        ev.set_source(source);
        ev.set_subs();
        ev.set_direct();
        seq.event_output_direct(&mut ev).unwrap();
    };
    let dump = sysex(1700);
    for (i, piece) in dump.chunks(256).enumerate() {
        emit(Event::new_ext(EventType::Sysex, piece));
        if i == 2 {
            emit(Event::new(
                EventType::Clock,
                &alsa::seq::EvQueueControl {
                    queue: 0,
                    value: (),
                },
            ));
        }
    }

    assert_eq!(next(&rx).data, [0xf8]);
    assert_eq!(next(&rx).data, dump);
}

/// A device whose port can be pulled out and plugged back in at the same address.
#[cfg(target_os = "linux")]
struct Device {
    seq: alsa::seq::Seq,
    port: std::ffi::CString,
}

#[cfg(target_os = "linux")]
impl Device {
    fn new(name: &str) -> Device {
        let seq = alsa::seq::Seq::open(None, None, false).unwrap();
        seq.set_client_name(&std::ffi::CString::new(name).unwrap())
            .unwrap();
        let port = std::ffi::CString::new(format!("{name} port")).unwrap();
        let device = Device { seq, port };
        device.plug_in();
        device
    }

    fn plug_in(&self) -> i32 {
        use alsa::seq::{PortCap, PortType};
        self.seq
            .create_simple_port(
                &self.port,
                PortCap::READ | PortCap::SUBS_READ | PortCap::WRITE | PortCap::SUBS_WRITE,
                PortType::MIDI_GENERIC | PortType::APPLICATION,
            )
            .unwrap()
    }
}

/// The handles of an input and an output opened on `device`.
#[cfg(target_os = "linux")]
fn open_both(connections: &mut Connections) -> (u32, u32) {
    let ports = connections.list();
    assert_eq!(
        (ports.inputs.len(), ports.outputs.len()),
        (1, 1),
        "{ports:?}"
    );
    let input = connections
        .open_input(&ports.inputs[0].id, true, |_| {})
        .unwrap();
    let output = connections.open_output(&ports.outputs[0].id).unwrap();
    (input, output)
}

#[cfg(target_os = "linux")]
#[test]
fn sending_to_a_port_that_has_gone_fails() {
    let _turn = turn();
    let name = unique();
    let device = Device::new(&name);
    let mut connections = Connections::new(Some(name)).unwrap();
    let (input, output) = open_both(&mut connections);
    connections.send(output, &[0xf8]).unwrap();
    assert!(connections.reap().is_empty());

    device.seq.delete_port(0).unwrap();

    assert_eq!(connections.send(output, &[0xf8]), Err(GONE.to_string()));
    let mut gone = connections.reap();
    gone.sort();
    assert_eq!(gone, [input, output]);
    assert!(connections.reap().is_empty(), "reported once");
    assert_eq!(connections.send(output, &sysex(139)), Err(GONE.to_string()));
}

#[cfg(target_os = "linux")]
#[test]
fn a_port_back_at_the_same_address_is_still_reported() {
    let _turn = turn();
    let name = unique();
    let device = Device::new(&name);
    let mut connections = Connections::new(Some(name)).unwrap();
    let before = connections.list();
    let (input, output) = open_both(&mut connections);

    device.seq.delete_port(0).unwrap();
    assert_eq!(device.plug_in(), 0);
    assert_eq!(connections.list(), before);

    let mut gone = connections.reap();
    gone.sort();
    assert_eq!(gone, [input, output]);
    assert!(connections.send(output, &[0xf8]).is_err());

    // Opening it again works, and the old news does not close the new connection.
    let (tx, rx) = channel();
    let id = before.inputs[0].id.clone();
    connections
        .open_input(&id, true, move |m| tx.send(m).unwrap())
        .unwrap();
    let mut clock = alsa::seq::Event::new(
        alsa::seq::EventType::Clock,
        &alsa::seq::EvQueueControl {
            queue: 0,
            value: (),
        },
    );
    clock.set_source(0);
    clock.set_subs();
    clock.set_direct();
    device.seq.event_output_direct(&mut clock).unwrap();
    assert_eq!(next(&rx).data, [0xf8]);
    assert!(connections.reap().is_empty());
}

#[cfg(target_os = "linux")]
#[test]
fn a_device_that_vanishes_whole_is_reported() {
    let _turn = turn();
    let name = unique();
    let device = Device::new(&name);
    let mut connections = Connections::new(Some(name)).unwrap();
    let (input, output) = open_both(&mut connections);

    drop(device);

    assert_eq!(connections.send(output, &[0xf8]), Err(GONE.to_string()));
    let mut gone = connections.reap();
    gone.sort();
    assert_eq!(gone, [input, output]);
}

/// The clock source's port is opened without SysEx: the relay ignores it, and midir holds back
/// everything behind an unfinished one.
#[cfg(target_os = "linux")]
#[test]
fn without_sysex_a_dump_holds_nothing_back() {
    let _turn = turn();
    use alsa::seq::{EvQueueControl, Event, EventType};

    let name = unique();
    let device = Device::new(&name);
    let mut connections = Connections::new(Some(name)).unwrap();
    let id = connections.list().inputs[0].id.clone();
    let (tx, rx) = channel();
    connections
        .open_input(&id, false, move |m| tx.send(m).unwrap())
        .unwrap();

    let emit = |mut ev: Event| {
        ev.set_source(0);
        ev.set_subs();
        ev.set_direct();
        device.seq.event_output_direct(&mut ev).unwrap();
    };
    let tick = || {
        Event::new(
            EventType::Clock,
            &EvQueueControl {
                queue: 0,
                value: (),
            },
        )
    };

    // A dump cut off before its end, as when a device is switched off.
    emit(Event::new_ext(EventType::Sysex, &sysex(1700)[..256]));
    emit(tick());
    assert_eq!(next(&rx).data, [0xf8]);

    // A whole one with a tick inside: the tick comes through and the dump does not.
    let dump = sysex(1700);
    emit(Event::new_ext(EventType::Sysex, &dump[..256]));
    emit(tick());
    emit(Event::new_ext(EventType::Sysex, &dump[256..]));
    emit(Event::new(
        EventType::Start,
        &EvQueueControl {
            queue: 0,
            value: (),
        },
    ));
    assert_eq!(next(&rx).data, [0xf8]);
    assert_eq!(next(&rx).data, [0xfa]);
}

/// Every open input takes one of the few sequencer queues the whole system shares, and midir
/// panics when none is left.
#[cfg(target_os = "linux")]
#[test]
fn only_a_few_inputs_can_be_open_at_once() {
    let _turn = turn();
    let name = unique();
    let _device = Device::new(&name);
    let mut connections = Connections::new(Some(name)).unwrap();
    let id = connections.list().inputs[0].id.clone();
    let handles: Vec<u32> = (0..MAX_INPUTS)
        .map(|_| connections.open_input(&id, true, |_| {}).unwrap())
        .collect();
    assert!(connections.open_input(&id, true, |_| {}).is_err());
    connections.close(handles[0]);
    connections.open_input(&id, true, |_| {}).unwrap();
}

/// A virtual synth and drum machine, with the synth open and ready to be clocked.
struct Rig {
    /// What every port's name starts with.
    name: String,
    drums: Option<MidiOutputConnection>,
    synth_out: Option<MidiOutputConnection>,
    /// Held to keep the port there.
    _synth_in: MidiInputConnection<()>,
    received: Receiver<Vec<u8>>,
    connections: Connections,
    input: u32,
    output: u32,
    source: String,
    states: Receiver<ClockState>,
    clock: u32,
}

fn rig() -> Rig {
    let name = unique();
    let out = |port: &str| {
        MidiOutput::new(&name)
            .expect("ALSA sequencer")
            .create_virtual(&format!("{name} {port}"))
            .expect("virtual port")
    };
    let drums = out("drums");
    let synth_out = out("synth out");
    let mut input = MidiInput::new(&name).expect("ALSA sequencer");
    input.ignore(Ignore::None);
    let (tx, received) = channel();
    let synth_in = input
        .create_virtual(
            &format!("{name} synth in"),
            move |_, bytes, _| tx.send(bytes.to_vec()).unwrap(),
            (),
        )
        .expect("virtual port");

    let mut connections = Connections::new(Some(name.clone())).expect("ALSA sequencer");
    let ports = connections.list();
    let find = |ports: &[kiwi106_editor_lib::midi::Port], end: &str| {
        let port = ports.iter().find(|p| p.name.ends_with(end));
        port.unwrap_or_else(|| panic!("no {end} in {ports:?}"))
            .id
            .clone()
    };
    let source = find(&ports.inputs, "drums");
    let input = connections
        .open_input(&find(&ports.inputs, "synth out"), true, |_| {})
        .unwrap();
    let output = connections
        .open_output(&find(&ports.outputs, "synth in"))
        .unwrap();
    let (tx, states) = channel();
    let clock = connections
        .start_clock(&source, input, output, 6, move |s| tx.send(s).unwrap())
        .unwrap();
    Rig {
        name,
        drums: Some(drums),
        synth_out: Some(synth_out),
        _synth_in: synth_in,
        received,
        connections,
        input,
        output,
        source,
        states,
        clock,
    }
}

impl Rig {
    fn drum(&mut self, byte: u8) {
        self.drums.as_mut().unwrap().send(&[byte]).unwrap();
    }

    fn synth_gets(&self) -> Vec<u8> {
        self.received.recv_timeout(WAIT).expect("a message")
    }

    fn synth_gets_nothing(&self) -> bool {
        self.received
            .recv_timeout(Duration::from_millis(200))
            .is_err()
    }

    /// Ticks evenly apart, and whether each reached the synth.
    fn ticks(&mut self, n: usize) -> Vec<bool> {
        (0..n)
            .map(|_| {
                std::thread::sleep(Duration::from_millis(50));
                self.drum(0xf8);
                self.received
                    .recv_timeout(Duration::from_millis(100))
                    .is_ok()
            })
            .collect()
    }
}

#[test]
fn clocks_the_synth_from_another_port_and_reports_the_beat() {
    let _turn = turn();
    let mut rig = rig();
    rig.drum(0xfa);
    rig.drum(0xf8);
    assert_eq!(rig.synth_gets(), [0xfa]);
    assert_eq!(rig.synth_gets(), [0xf8]);
    for _ in 0..30 {
        std::thread::sleep(Duration::from_millis(20));
        rig.drum(0xf8);
        assert_eq!(rig.synth_gets(), [0xf8]);
    }
    let running = std::iter::from_fn(|| rig.states.recv_timeout(WAIT).ok())
        .find(|s| s.running)
        .expect("a running clock");
    let bpm = running.bpm.expect("a tempo");
    assert!(bpm > 60.0 && bpm < 130.0, "{bpm}");
    // The source falls silent.
    let stopped = std::iter::from_fn(|| rig.states.recv_timeout(WAIT).ok())
        .find(|s| !s.running)
        .expect("a stopped clock");
    assert_eq!(stopped, ClockState::default());
}

/// Notes that come two ticks after the beat, so that four ticks are held back.
#[test]
fn the_synths_arp_notes_hold_ticks_back() {
    let _turn = turn();
    let mut rig = rig();
    rig.drum(0xfa);
    rig.drum(0xf8);
    assert_eq!(rig.synth_gets(), [0xfa]);
    assert_eq!(rig.synth_gets(), [0xf8]);
    let mut passed = Vec::new();
    for count in [2, 6] {
        passed.extend(rig.ticks(count));
        std::thread::sleep(Duration::from_millis(5));
        let note = [0x90, 60, 100];
        rig.synth_out.as_mut().unwrap().send(&note).unwrap();
    }
    assert!(passed.iter().all(|&p| p), "{passed:?}");
    let after = rig.ticks(10);
    assert_eq!(after.iter().filter(|&&p| !p).count(), 4, "{after:?}");
}

#[test]
fn an_arp_step_of_none_leaves_the_clock_alone() {
    let _turn = turn();
    let mut rig = rig();
    rig.connections.set_clock_step(rig.clock, 0);
    rig.drum(0xfa);
    rig.drum(0xf8);
    assert_eq!(rig.synth_gets(), [0xfa]);
    assert_eq!(rig.synth_gets(), [0xf8]);
    for count in [2, 6] {
        rig.ticks(count);
        std::thread::sleep(Duration::from_millis(5));
        let note = [0x90, 60, 100];
        rig.synth_out.as_mut().unwrap().send(&note).unwrap();
    }
    let after = rig.ticks(10);
    assert!(after.iter().all(|&p| p), "{after:?}");
}

#[test]
fn a_closed_clock_sends_nothing_and_a_new_one_replaces_the_old() {
    let _turn = turn();
    let mut rig = rig();
    // Each new one takes the place of the last, however many are asked for.
    for _ in 0..4 {
        let (input, output, source) = (rig.input, rig.output, rig.source.clone());
        rig.clock = rig
            .connections
            .start_clock(&source, input, output, 6, |_| {})
            .unwrap();
    }
    rig.drum(0xfa);
    rig.drum(0xf8);
    assert_eq!(rig.synth_gets(), [0xfa]);
    assert_eq!(rig.synth_gets(), [0xf8]);
    assert!(rig.synth_gets_nothing(), "one clock only");
    rig.connections.close(rig.clock);
    rig.drum(0xf8);
    assert!(rig.synth_gets_nothing());
}

#[cfg(target_os = "linux")]
#[test]
fn a_clock_whose_source_goes_is_reported() {
    let _turn = turn();
    let mut rig = rig();
    rig.drums = None;
    assert_eq!(rig.connections.reap(), [rig.clock]);
}

/// Losing either of the synth's ports ends the clock, and only that port is reported.
#[cfg(target_os = "linux")]
#[test]
fn a_clock_ends_with_the_synths_port() {
    let _turn = turn();
    let mut rig = rig();
    rig.synth_out = None;
    assert_eq!(rig.connections.reap(), [rig.input]);
    rig.drum(0xfa);
    rig.drum(0xf8);
    assert!(rig.synth_gets_nothing());
}

/// The page resumes a source on this answer.
#[test]
fn a_clock_from_a_source_that_is_not_there_says_it_is_gone() {
    let _turn = turn();
    let mut rig = rig();
    let (input, output) = (rig.input, rig.output);
    let started = rig
        .connections
        .start_clock("999:0", input, output, 6, |_| {});
    assert_eq!(started, Err(INPUT_GONE.to_string()));
}

#[test]
fn closing_the_synth_ends_the_clock() {
    let _turn = turn();
    let mut rig = rig();
    rig.connections.close(rig.output);
    rig.drum(0xfa);
    rig.drum(0xf8);
    assert!(rig.synth_gets_nothing());
}

/// The clock source's port is opened without SysEx, so a dump cut off there holds no tick back.
#[cfg(target_os = "linux")]
#[test]
fn an_unfinished_dump_from_the_source_holds_no_tick_back() {
    let _turn = turn();
    use alsa::seq::{EvQueueControl, Event, EventType};

    let mut rig = rig();
    // A source that can send part of a dump.
    let device = Device::new(&rig.name);
    let ports = rig.connections.list();
    let source = ports.inputs.iter().find(|p| p.name.ends_with(" port"));
    let source = source.expect("the new source").id.clone();
    rig.connections
        .start_clock(&source, rig.input, rig.output, 6, |_| {})
        .unwrap();

    let emit = |mut ev: Event| {
        ev.set_source(0);
        ev.set_subs();
        ev.set_direct();
        device.seq.event_output_direct(&mut ev).unwrap();
    };
    let real_time = EvQueueControl {
        queue: 0,
        value: (),
    };
    emit(Event::new_ext(EventType::Sysex, &sysex(1700)[..256]));
    emit(Event::new(EventType::Start, &real_time));
    emit(Event::new(EventType::Clock, &real_time));
    assert_eq!(rig.synth_gets(), [0xfa]);
    assert_eq!(rig.synth_gets(), [0xf8]);
}
