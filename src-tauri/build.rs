fn main() {
    // Naming the commands puts each one behind a permission in capabilities/.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "midi_ports",
            "midi_watch",
            "midi_now",
            "midi_open_input",
            "midi_open_output",
            "midi_send",
            "midi_close",
            "midi_clock_start",
            "midi_clock_step",
            "midi_reset",
            "firmware_support",
            "firmware_send",
            "close_watch",
            "close_hold",
            "close_keep_open",
            "save_file",
        ]),
    ))
    .expect("tauri build");
}
