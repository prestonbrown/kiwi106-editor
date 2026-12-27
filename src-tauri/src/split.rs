//! Cuts a run of MIDI bytes into single messages.

/// The messages in `bytes`, and whether every one of them is well formed. Real-time bytes
/// (F8-FF) may sit inside another message; each comes out on its own, ahead of the message
/// that surrounds it. Bytes that form no whole message are kept, never dropped.
pub fn split(bytes: &[u8]) -> (Vec<Vec<u8>>, bool) {
    let mut out = Vec::new();
    let mut current: Vec<u8> = Vec::new();
    // Bytes the current message still needs; None while in SysEx or outside any message.
    let mut need: Option<usize> = None;
    let mut whole = true;

    for &b in bytes {
        if b >= 0xf8 {
            out.push(vec![b]);
        } else if b == 0xf7 && current.first() == Some(&0xf0) {
            current.push(b);
            out.push(std::mem::take(&mut current));
        } else if b >= 0x80 {
            if !current.is_empty() {
                whole = false;
                out.push(std::mem::take(&mut current));
            }
            current.push(b);
            need = match b {
                0x80..=0xbf | 0xe0..=0xef | 0xf2 => Some(2),
                0xc0..=0xdf | 0xf1 | 0xf3 => Some(1),
                0xf6 => Some(0),
                0xf0 => None,
                _ => {
                    whole = false;
                    Some(0)
                }
            };
        } else {
            // A data byte with no status before it.
            if current.is_empty() {
                whole = false;
                need = None;
            }
            current.push(b);
            need = need.map(|n| n.saturating_sub(1));
        }
        if need == Some(0) && !current.is_empty() {
            need = None;
            out.push(std::mem::take(&mut current));
        }
    }
    if !current.is_empty() {
        whole = false;
        out.push(current);
    }
    (out, whole)
}

#[cfg(test)]
mod tests {
    use super::split;

    fn messages(bytes: &[u8]) -> Vec<Vec<u8>> {
        split(bytes).0
    }

    #[test]
    fn leaves_single_messages_alone() {
        for m in [
            &[0x90, 60, 100][..],
            &[0xc1, 5],
            &[0xf8],
            &[0xf6],
            &[0xf0, 1, 2, 0xf7],
        ] {
            assert_eq!(split(m), (vec![m.to_vec()], true));
        }
    }

    #[test]
    fn separates_messages_sent_together() {
        assert_eq!(
            split(&[0x90, 60, 100, 0xc0, 3, 0xf0, 7, 0xf7, 0x80, 60, 0]),
            (
                vec![
                    vec![0x90, 60, 100],
                    vec![0xc0, 3],
                    vec![0xf0, 7, 0xf7],
                    vec![0x80, 60, 0]
                ],
                true
            )
        );
    }

    #[test]
    fn lifts_real_time_bytes_out_of_a_message() {
        assert_eq!(
            split(&[0xf0, 1, 0xf8, 2, 0xfa, 3, 0xf7]),
            (
                vec![vec![0xf8], vec![0xfa], vec![0xf0, 1, 2, 3, 0xf7]],
                true
            )
        );
        assert_eq!(
            messages(&[0x90, 60, 0xf8, 100]),
            vec![vec![0xf8], vec![0x90, 60, 100]]
        );
    }

    #[test]
    fn keeps_and_reports_what_is_not_a_whole_message() {
        for (bytes, parts) in [
            (&[0xf0, 1, 2][..], vec![vec![0xf0, 1, 2]]),
            (&[0x90, 60], vec![vec![0x90, 60]]),
            (&[5, 6], vec![vec![5, 6]]),
            (
                &[0x90, 60, 0x80, 60, 0],
                vec![vec![0x90, 60], vec![0x80, 60, 0]],
            ),
            (&[0xf7], vec![vec![0xf7]]),
        ] {
            assert_eq!(split(bytes), (parts, false), "{bytes:02x?}");
        }
    }
}
