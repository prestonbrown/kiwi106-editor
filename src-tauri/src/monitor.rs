//! Notices that the port behind an open connection has gone. The system accepts whatever is
//! sent to a port that is no longer there, so nothing else would.

#[cfg(target_os = "linux")]
pub use announce::Monitor;
#[cfg(not(target_os = "linux"))]
pub use listing::Monitor;

/// ALSA's announce port reports every port that exits, including one that is back at the same
/// address by the time anyone looks.
#[cfg(target_os = "linux")]
mod announce {
    use std::ffi::CString;

    use alsa::seq::{Addr, EventType, PortCap, PortSubscribe, PortType, Seq};

    use crate::midi::{Lister, CLIENT};

    pub struct Monitor {
        seq: Seq,
    }

    impl Monitor {
        pub fn new() -> Result<Self, String> {
            let fail = |e: alsa::Error| format!("MIDI is not available: {e}");
            let seq = Seq::open(None, None, true).map_err(fail)?;
            let name = CString::new(CLIENT).map_err(|e| e.to_string())?;
            seq.set_client_name(&name).map_err(fail)?;
            let port = seq
                .create_simple_port(
                    &name,
                    PortCap::WRITE | PortCap::NO_EXPORT,
                    PortType::APPLICATION,
                )
                .map_err(fail)?;
            let announcements = PortSubscribe::empty().map_err(fail)?;
            announcements.set_sender(Addr::system_announce());
            announcements.set_dest(Addr {
                client: seq.client_id().map_err(fail)?,
                port,
            });
            seq.subscribe_port(&announcements).map_err(fail)?;
            Ok(Monitor { seq })
        }

        /// Which of the `open` connections, as (handle, port id, is input), have lost their
        /// port since the last call. Never waits.
        pub fn departed(&mut self, open: &[(u32, &str, bool)], _: &Lister) -> Vec<u32> {
            let mut exited: Vec<Addr> = Vec::new();
            let mut clients: Vec<i32> = Vec::new();
            let mut lost_count = false;
            let mut input = self.seq.input();
            loop {
                match input.event_input_pending(true) {
                    Ok(0) => break,
                    Ok(_) => {}
                    Err(e) if e.errno() == libc::EAGAIN => break,
                    Err(_) => {
                        lost_count = true;
                        break;
                    }
                }
                match input.event_input() {
                    Ok(event) => match (event.get_type(), event.get_data::<Addr>()) {
                        (EventType::PortExit, Some(a)) => exited.push(a),
                        (EventType::ClientExit, Some(a)) => clients.push(a.client),
                        _ => {}
                    },
                    Err(e) if e.errno() == libc::EAGAIN => break,
                    Err(_) => {
                        lost_count = true;
                        break;
                    }
                }
            }
            open.iter()
                .filter(|(_, id, _)| {
                    // Announcements were dropped, so any port may have gone.
                    lost_count
                        || id.split_once(':').is_some_and(|(client, port)| {
                            let client = client.parse().ok();
                            let port = port.parse().ok();
                            clients.iter().any(|&c| Some(c) == client)
                                || exited
                                    .iter()
                                    .any(|a| Some(a.client) == client && Some(a.port) == port)
                        })
                })
                .map(|&(handle, _, _)| handle)
                .collect()
        }
    }
}

/// Elsewhere the list of ports is all there is to go by. A port unplugged and back between two
/// looks goes unnoticed.
#[cfg(not(target_os = "linux"))]
mod listing {
    use crate::midi::Lister;

    pub struct Monitor;

    impl Monitor {
        pub fn new() -> Result<Self, String> {
            Ok(Monitor)
        }

        /// Which of the `open` connections, as (handle, port id, is input), are no longer listed.
        pub fn departed(&mut self, open: &[(u32, &str, bool)], lister: &Lister) -> Vec<u32> {
            if open.is_empty() {
                return Vec::new();
            }
            let ports = lister.list();
            open.iter()
                .filter(|&&(_, id, is_input)| {
                    let side = if is_input {
                        &ports.inputs
                    } else {
                        &ports.outputs
                    };
                    !side.iter().any(|p| p.id == id)
                })
                .map(|&(handle, _, _)| handle)
                .collect()
        }
    }
}
