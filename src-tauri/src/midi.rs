//! MIDI ports through midir. Nothing here knows about Tauri.

use std::collections::{HashMap, HashSet};

use midir::{Ignore, MidiInput, MidiInputConnection, MidiOutput, MidiOutputConnection};
use serde::Serialize;

use crate::{clock, monitor::Monitor, split::split};

/// Our ALSA client name. Ports under it are our own connections and are not listed.
pub const CLIENT: &str = "Kiwi-106 Editor";

/// What `send` answers when the port has been unplugged or its program has quit.
pub const GONE: &str = "The MIDI port is gone";

/// The editor opens two: the synth and a clock source.
pub const MAX_INPUTS: usize = 4;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Port {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
pub struct PortList {
    pub inputs: Vec<Port>,
    pub outputs: Vec<Port>,
}

/// One message and when it arrived, on [`clock::now_ms`]'s scale.
#[derive(Clone, Debug, Serialize)]
pub struct Incoming {
    pub at: f64,
    pub data: Vec<u8>,
}

/// The name shown for a port. midir's ALSA names are "client:port 24:0", and the numbers
/// change when a device is plugged in again, which would lose a saved choice.
fn display_name(raw: &str) -> String {
    let is_address = |s: &str| {
        s.split_once(':')
            .is_some_and(|(a, b)| a.parse::<u32>().is_ok() && b.parse::<u32>().is_ok())
    };
    let name = match raw.rsplit_once(' ') {
        Some((name, address)) if is_address(address) => name,
        _ => raw,
    };
    match name.split_once(':') {
        Some((client, port)) if port.starts_with(client) => port.to_string(),
        _ => name.to_string(),
    }
}

/// Ports to offer, from (id, midir name) pairs. `prefix` limits them to names starting with it.
fn visible(raw: impl Iterator<Item = (String, String)>, prefix: Option<&str>) -> Vec<Port> {
    let mut seen: HashMap<String, u32> = HashMap::new();
    raw.filter(|(_, raw)| {
        !raw.strip_prefix(CLIENT)
            .is_some_and(|rest| rest.starts_with(':'))
    })
    .map(|(id, raw)| (id, display_name(&raw)))
    .filter(|(_, name)| prefix.is_none_or(|p| name.starts_with(p)))
    .map(|(id, name)| {
        let n = seen.entry(name.clone()).or_default();
        *n += 1;
        let name = if *n > 1 { format!("{name} #{n}") } else { name };
        Port { id, name }
    })
    .collect()
}

fn new_input() -> Result<MidiInput, String> {
    let mut input = MidiInput::new(CLIENT).map_err(|e| format!("MIDI is not available: {e}"))?;
    // SysEx, clock and active sensing all matter.
    input.ignore(Ignore::None);
    Ok(input)
}

fn new_output() -> Result<MidiOutput, String> {
    MidiOutput::new(CLIENT).map_err(|e| format!("MIDI is not available: {e}"))
}

/// Lists ports. Holds its own handles so that listing repeatedly opens nothing new.
pub struct Lister {
    input: MidiInput,
    output: MidiOutput,
    prefix: Option<String>,
}

impl Lister {
    pub fn new(prefix: Option<String>) -> Result<Self, String> {
        Ok(Lister {
            input: new_input()?,
            output: new_output()?,
            prefix,
        })
    }

    pub fn list(&self) -> PortList {
        let prefix = self.prefix.as_deref();
        let inputs = self.input.ports();
        let outputs = self.output.ports();
        PortList {
            inputs: visible(
                inputs
                    .iter()
                    .filter_map(|p| Some((p.id(), self.input.port_name(p).ok()?))),
                prefix,
            ),
            outputs: visible(
                outputs
                    .iter()
                    .filter_map(|p| Some((p.id(), self.output.port_name(p).ok()?))),
                prefix,
            ),
        }
    }
}

enum Connection {
    // Held only to keep the port open; dropping it closes it.
    Input(#[allow(dead_code)] MidiInputConnection<()>),
    Output(MidiOutputConnection),
}

/// The open ports, by handle. Only ports the lister offers can be opened.
pub struct Connections {
    lister: Lister,
    monitor: Monitor,
    /// Each open connection, with the id of its port.
    open: HashMap<u32, (String, Connection)>,
    /// Handles closed because their port went, and those of them not yet reported.
    gone: HashSet<u32>,
    unreported: Vec<u32>,
    next: u32,
}

impl Connections {
    pub fn new(prefix: Option<String>) -> Result<Self, String> {
        Ok(Connections {
            lister: Lister::new(prefix)?,
            monitor: Monitor::new()?,
            open: HashMap::new(),
            gone: HashSet::new(),
            unreported: Vec::new(),
            next: 1,
        })
    }

    pub fn list(&self) -> PortList {
        self.lister.list()
    }

    /// Closes connections whose port has gone. Every call that relies on a port does this
    /// first, so nothing is sent into a port that is no longer there.
    fn drop_departed(&mut self) {
        let open: Vec<(u32, &str, bool)> = self
            .open
            .iter()
            .map(|(&handle, (id, c))| (handle, id.as_str(), matches!(c, Connection::Input(_))))
            .collect();
        for handle in self.monitor.departed(&open, &self.lister) {
            self.open.remove(&handle);
            self.gone.insert(handle);
            self.unreported.push(handle);
        }
    }

    /// The handles closed because their port went, once each.
    pub fn reap(&mut self) -> Vec<u32> {
        self.drop_departed();
        std::mem::take(&mut self.unreported)
    }

    fn keep(&mut self, id: &str, connection: Connection) -> u32 {
        let handle = self.next;
        self.next += 1;
        self.open.insert(handle, (id.to_string(), connection));
        handle
    }

    /// `sink` gets every message in arrival order, on the port's own thread. Without `sysex`,
    /// Linux drops SysEx at the port: midir would otherwise hold back everything that follows
    /// a piece of one until its end arrives.
    pub fn open_input(
        &mut self,
        id: &str,
        sysex: bool,
        mut sink: impl FnMut(Incoming) + Send + 'static,
    ) -> Result<u32, String> {
        // First, so that old news about this port cannot close the new connection.
        self.drop_departed();
        if !self.list().inputs.iter().any(|p| p.id == id) {
            return Err("That MIDI input is gone".into());
        }
        let inputs = self
            .open
            .values()
            .filter(|(_, c)| matches!(c, Connection::Input(_)));
        if inputs.count() >= MAX_INPUTS {
            return Err("Too many MIDI inputs are open".into());
        }
        let mut input = new_input()?;
        // Elsewhere midir drops the held messages along with an ignored SysEx.
        if !sysex && cfg!(target_os = "linux") {
            input.ignore(Ignore::Sysex);
        }
        let port = input.find_port_by_id(id).ok_or("That MIDI input is gone")?;
        let connection = input
            .connect(
                &port,
                "in",
                move |_, bytes, _| {
                    let at = clock::now_ms();
                    // A clock tick arriving during a SysEx dump is delivered inside it.
                    for data in split(bytes).0 {
                        sink(Incoming { at, data });
                    }
                },
                (),
            )
            .map_err(|e| format!("Could not open the MIDI input: {e}"))?;
        Ok(self.keep(id, Connection::Input(connection)))
    }

    pub fn open_output(&mut self, id: &str) -> Result<u32, String> {
        self.drop_departed();
        if !self.list().outputs.iter().any(|p| p.id == id) {
            return Err("That MIDI output is gone".into());
        }
        let output = new_output()?;
        let port = output
            .find_port_by_id(id)
            .ok_or("That MIDI output is gone")?;
        let connection = output
            .connect(&port, "out")
            .map_err(|e| format!("Could not open the MIDI output: {e}"))?;
        Ok(self.keep(id, Connection::Output(connection)))
    }

    /// An empty `bytes` sends nothing and only checks that the port is still there.
    pub fn send(&mut self, handle: u32, bytes: &[u8]) -> Result<(), String> {
        self.drop_departed();
        if self.gone.contains(&handle) {
            return Err(GONE.into());
        }
        let Some((_, Connection::Output(output))) = self.open.get_mut(&handle) else {
            return Err("The MIDI output is closed".into());
        };
        let (messages, whole) = split(bytes);
        if !whole {
            return Err("Not a whole MIDI message".into());
        }
        // midir sends only the first message of a buffer.
        for message in messages {
            output
                .send(&message)
                .map_err(|e| format!("MIDI send failed: {e}"))?;
        }
        Ok(())
    }

    pub fn close(&mut self, handle: u32) {
        self.open.remove(&handle);
    }

    pub fn close_all(&mut self) {
        self.open.clear();
        self.unreported.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn raw(names: &[&str]) -> impl Iterator<Item = (String, String)> {
        names
            .iter()
            .enumerate()
            .map(|(i, n)| (i.to_string(), n.to_string()))
            .collect::<Vec<_>>()
            .into_iter()
    }

    fn names(ports: Vec<Port>) -> Vec<String> {
        ports.into_iter().map(|p| p.name).collect()
    }

    #[test]
    fn names_drop_the_alsa_address_and_the_repeated_client() {
        assert_eq!(display_name("UM-ONE:UM-ONE MIDI 1 24:0"), "UM-ONE MIDI 1");
        assert_eq!(
            display_name("Midi Through:Midi Through Port-0 14:0"),
            "Midi Through Port-0"
        );
        assert_eq!(display_name("Synth:out 128:0"), "Synth:out");
        assert_eq!(
            display_name("Studio 2:1"),
            "Studio 2:1".rsplit_once(' ').unwrap().0
        );
    }

    #[test]
    fn hides_our_own_ports_and_numbers_twins() {
        let ports = visible(
            raw(&[
                "Kiwi-106 Editor:in 130:0",
                "A:A MIDI 1 20:0",
                "A:A MIDI 1 24:0",
            ]),
            None,
        );
        assert_eq!(ports[0].id, "1");
        assert_eq!(names(ports), ["A MIDI 1", "A MIDI 1 #2"]);
    }

    #[test]
    fn a_prefix_hides_every_other_port() {
        let all = &["UM-ONE:UM-ONE MIDI 1 24:0", "test-7:test-7 out 130:0"];
        assert_eq!(names(visible(raw(all), Some("test-7"))), ["test-7 out"]);
        assert!(visible(raw(all), Some("nothing")).is_empty());
    }
}
