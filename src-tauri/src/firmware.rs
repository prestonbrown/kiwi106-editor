//! Sends a firmware file to the synth: one long SysEx, in small pieces at an even rate. The synth
//! takes it only in load mode and answers nothing.

use std::time::{Duration, Instant};
#[cfg(any(target_os = "linux", test))]
use std::io;

/// Bytes in each piece. USB carries a SysEx three bytes at a time, and macOS loses a byte of every
/// piece that does not divide by three.
const PIECE: usize = 24;
/// Bytes a second. The MIDI cable carries 3125, and the synth writes its memory as they arrive.
const RATE: f64 = 2600.0;
/// Falling further behind than this moves the schedule, so that a stalled computer does not
/// catch up in a burst.
const STALL: Duration = Duration::from_millis(100);
/// Time for the last bytes to leave the computer before the port closes.
const TAIL: Duration = Duration::from_millis(500);

/// How long a full port may take nothing before the sending counts as failed.
#[cfg(any(target_os = "linux", test))]
const PATIENCE: Duration = Duration::from_secs(3);

/// Takes the next piece of the message.
pub type Write = Box<dyn FnMut(&[u8]) -> Result<(), String>>;

/// Refuses all but a Kiwi-106 boot or program load. The page checks the whole file
/// (src/lib/protocol/firmware.ts).
pub fn check(message: &[u8]) -> Result<(), String> {
    let header = matches!(
        message,
        [0xf0, 0x00, 0x21, 0x16, 0x60, 0x03, 0x60 | 0x61, 0x00, 0x00, .., 0xf7]
    );
    let one = header && message[1..message.len() - 1].iter().all(|&b| b < 0x80);
    if one {
        Ok(())
    } else {
        Err("Not a Kiwi-106 firmware message".into())
    }
}

/// Writes `message` in pieces, each timed against the start, telling `progress` how many bytes
/// have gone. Stops at the first piece that cannot be written.
pub fn send(message: &[u8], write: &mut Write, mut progress: impl FnMut(usize)) -> Result<(), String> {
    check(message)?;
    let mut start = Instant::now();
    let mut sent = 0;
    for piece in message.chunks(PIECE) {
        write(piece)?;
        sent += piece.len();
        progress(sent);
        let due = start + Duration::from_secs_f64(sent as f64 / RATE);
        let now = Instant::now();
        match due.checked_duration_since(now) {
            Some(early) => std::thread::sleep(early),
            None if now - due > STALL => start += now - due,
            None => {}
        }
    }
    std::thread::sleep(TAIL);
    Ok(())
}

/// Whether this system can send a file as one message: "ready", "unsupported" or "mobile".
///
/// midir's WinMM output takes a SysEx only whole.
pub fn support() -> &'static str {
    if cfg!(any(target_os = "linux", target_os = "macos")) {
        "ready"
    } else if cfg!(any(target_os = "ios", target_os = "android")) {
        "mobile"
    } else {
        "unsupported"
    }
}

/// Writes the whole of `piece`, waiting while the port has no room. `some` takes what fits.
#[cfg(any(target_os = "linux", test))]
fn all(piece: &[u8], mut some: impl FnMut(&[u8]) -> io::Result<usize>) -> Result<(), String> {
    let mut rest = piece;
    let mut since = Instant::now();
    while !rest.is_empty() {
        match some(rest) {
            Ok(n) if n > 0 => {
                rest = &rest[n..];
                since = Instant::now();
            }
            Err(e) if e.kind() != io::ErrorKind::WouldBlock => {
                return Err(format!("MIDI send failed: {e}"))
            }
            _ if since.elapsed() > PATIENCE => return Err("The MIDI port stopped taking data".into()),
            _ => std::thread::sleep(Duration::from_millis(2)),
        }
    }
    Ok(())
}

/// Writes to the hardware port itself (ALSA rawmidi), not through the sequencer. The sequencer
/// drops bytes when the port is full without telling the sender, and lets other programs write
/// between the pieces. An open rawmidi port blocks when full and belongs to one writer.
#[cfg(target_os = "linux")]
pub fn open(id: &str) -> Result<Write, String> {
    use alsa::seq::{Addr, PortType, Seq};

    const NOT_HARDWARE: &str = "Connect the synth through a MIDI interface to update it";
    let gone = |_| crate::midi::GONE.to_string();
    let addr = id
        .split_once(':')
        .and_then(|(client, port)| {
            Some(Addr {
                client: client.parse().ok()?,
                port: port.parse().ok()?,
            })
        })
        .ok_or(crate::midi::GONE)?;
    let seq = Seq::open(None, None, false).map_err(gone)?;
    let port = seq.get_any_port_info(addr).map_err(gone)?;
    let card = seq.get_any_client_info(addr.client).map_err(gone)?.get_card();
    let card = match card {
        Ok(card) if card >= 0 && port.get_type().contains(PortType::HARDWARE) => card,
        _ => return Err(NOT_HARDWARE.into()),
    };
    // The kernel numbers a card's sequencer ports 32 to a rawmidi device (seq_midi.c).
    let device = format!("hw:{card},{},{}", addr.port / 32, addr.port % 32);
    let raw = alsa::Rawmidi::new(&device, alsa::Direction::Playback, true).map_err(|e| {
        if e.errno() == libc::EBUSY {
            "Another program is using that MIDI port. Close it and try again.".to_string()
        } else {
            format!("Could not open the MIDI output: {e}")
        }
    })?;
    // A different name would mean a different port.
    let name = raw.info().and_then(|i| i.get_subdevice_name()).map_err(gone)?;
    if !name.is_empty() && port.get_name().map_err(gone)? != name {
        return Err(NOT_HARDWARE.into());
    }

    Ok(Box::new(move |piece| {
        all(piece, |rest| {
            raw.write(rest)
                .map_err(|e| io::Error::from_raw_os_error(e.errno()))
        })
    }))
}

/// CoreMIDI lets a SysEx run over many packets.
#[cfg(target_os = "macos")]
pub fn open(id: &str) -> Result<Write, String> {
    let output = midir::MidiOutput::new(crate::midi::CLIENT).map_err(|e| e.to_string())?;
    let port = output.find_port_by_id(id).ok_or(crate::midi::GONE)?;
    let mut connection = output
        .connect(&port, "firmware")
        .map_err(|e| format!("Could not open the MIDI output: {e}"))?;
    // When MIDI starts up, macOS asks every device what it is, in the middle of anything being sent.
    std::thread::sleep(Duration::from_secs(4));
    Ok(Box::new(move |piece| {
        connection
            .send(piece)
            .map_err(|e| format!("MIDI send failed: {e}"))
    }))
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
pub fn open(_: &str) -> Result<Write, String> {
    Err("This system cannot send firmware".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    fn recorder() -> (Write, Arc<Mutex<Vec<u8>>>) {
        let got = Arc::new(Mutex::new(Vec::new()));
        let into = got.clone();
        let mut full = false;
        let write: Write = Box::new(move |piece| {
            all(piece, |rest| {
                full = !full;
                if full {
                    return Err(io::ErrorKind::WouldBlock.into());
                }
                let n = rest.len().min(7);
                into.lock().unwrap().extend_from_slice(&rest[..n]);
                Ok(n)
            })
        });
        (write, got)
    }

    #[test]
    fn only_a_firmware_message_is_sent_and_it_arrives_as_it_was() {
        let header = [0xf0, 0x00, 0x21, 0x16, 0x60, 0x03, 0x61, 0x00, 0x00];
        let mut good = header.to_vec();
        good.extend((0..200u32).map(|i| (i % 128) as u8));
        good.push(0xf7);
        let (mut write, got) = recorder();
        send(&good, &mut write, |_| {}).unwrap();
        assert_eq!(*got.lock().unwrap(), good);

        let changed = |at: usize, byte: u8| {
            let mut m = good.clone();
            m[at] = byte;
            m
        };
        // A patch dump, a blanked maker's number, no end, and an end part way through.
        for bad in [
            changed(6, 0x04),
            changed(2, 0x7f),
            good[..good.len() - 1].to_vec(),
            changed(100, 0xf7),
        ] {
            let (mut write, got) = recorder();
            assert!(send(&bad, &mut write, |_| {}).is_err());
            assert!(got.lock().unwrap().is_empty());
        }

        // A port that fails part way gets nothing more, and no F7 to end what it has.
        let mut pieces = Vec::new();
        let mut broken: Write = Box::new(move |piece| {
            pieces.extend_from_slice(piece);
            assert!(!pieces.contains(&0xf7));
            if pieces.len() > PIECE {
                return Err("gone".into());
            }
            Ok(())
        });
        assert_eq!(send(&good, &mut broken, |_| {}), Err("gone".into()));
    }
}
