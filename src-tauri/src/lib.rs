//! The desktop (and later mobile) shell: one window holding the editor, plus native MIDI.

pub mod clock;
mod close;
pub mod firmware;
pub mod midi;
mod monitor;
pub mod relay;
pub mod split;

mod app;

pub use app::run;
