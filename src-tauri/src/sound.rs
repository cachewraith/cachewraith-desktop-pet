//! Native sound effects (Linux).
//!
//! WebKitGTK plays audio through GStreamer, which needs plugin packages many
//! systems lack and can abort the page without them. On Linux the pet's
//! sounds are therefore played here instead, straight to ALSA (which
//! PipeWire and PulseAudio serve on every desktop distro). Windows keeps
//! using the webview's audio, which works out of the box there.
//!
//! One thread owns the output device; commands reach it over a channel.

use std::collections::HashMap;
use std::io::Cursor;
use std::sync::mpsc::{self, Sender};
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::Duration;

use rodio::source::{Function, SignalGenerator};
use rodio::{Decoder, DeviceSinkBuilder, Player, Source};
use serde::Deserialize;

/// Bundled clips, keyed by the names the frontend uses.
fn clip_bytes(name: &str) -> Option<&'static [u8]> {
    Some(match name {
        "eat" => include_bytes!("../../src/assets/sounds/nom-nom-nom.mp3"),
        "snore" => include_bytes!("../../src/assets/sounds/snore-mimimimimimi.mp3"),
        "slap" => include_bytes!("../../src/assets/sounds/slap-oh_LGvkhyt.mp3"),
        "typing" => include_bytes!("../../src/assets/sounds/among-us-typing.mp3"),
        _ => return None,
    })
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq)]
pub struct Note {
    /// Hz, already multiplied by the pet voice's pitch.
    pub frequency: f32,
    /// Seconds from the start of the sound.
    pub start: f32,
    /// Seconds.
    pub duration: f32,
}

enum Command {
    Clip {
        name: &'static str,
        bytes: &'static [u8],
        /// None: play once. Some(None): loop until stopped. Some(Some(d)):
        /// loop for `d`.
        looping: Option<Option<Duration>>,
        volume: f32,
    },
    Stop(String),
    Tones {
        notes: Vec<Note>,
        wave: Function,
        peak: f32,
    },
}

struct Engine {
    sender: Mutex<Sender<Command>>,
}

static ENGINE: OnceLock<Option<Engine>> = OnceLock::new();

/// Start the audio thread on first use; None when no output device works.
fn engine() -> Option<&'static Engine> {
    ENGINE
        .get_or_init(|| {
            let (ready_tx, ready_rx) = mpsc::channel::<bool>();
            let (tx, rx) = mpsc::channel::<Command>();
            thread::Builder::new()
                .name("cachewraith-audio".into())
                .spawn(move || {
                    let mut device = match DeviceSinkBuilder::open_default_sink() {
                        Ok(device) => device,
                        Err(error) => {
                            eprintln!("[cachewraith] no audio output: {error}");
                            let _ = ready_tx.send(false);
                            return;
                        }
                    };
                    device.log_on_drop(false);
                    let _ = ready_tx.send(true);
                    let mut clips: HashMap<String, Player> = HashMap::new();
                    for command in rx {
                        run(&device, &mut clips, command);
                    }
                })
                .ok()?;
            ready_rx
                .recv_timeout(Duration::from_secs(3))
                .unwrap_or(false)
                .then(|| Engine {
                    sender: Mutex::new(tx),
                })
        })
        .as_ref()
}

fn run(device: &rodio::MixerDeviceSink, clips: &mut HashMap<String, Player>, command: Command) {
    match command {
        Command::Clip {
            name,
            bytes,
            looping,
            volume,
        } => {
            if let Some(old) = clips.remove(name) {
                old.stop();
            }
            let Ok(decoder) = Decoder::try_from(Cursor::new(bytes)) else {
                eprintln!("[cachewraith] could not decode clip {name}");
                return;
            };
            let player = Player::connect_new(device.mixer());
            player.set_volume(volume);
            match looping {
                None => player.append(decoder),
                Some(None) => player.append(decoder.buffered().repeat_infinite()),
                Some(Some(limit)) => {
                    player.append(decoder.buffered().repeat_infinite().take_duration(limit))
                }
            }
            clips.insert(name.to_string(), player);
        }
        Command::Stop(name) => {
            if let Some(player) = clips.remove(&name) {
                player.stop();
            }
        }
        Command::Tones { notes, wave, peak } => {
            let rate = device.config().sample_rate();
            for note in notes {
                let mut tone = SignalGenerator::new(rate, note.frequency, wave.clone())
                    .take_duration(Duration::from_secs_f32(note.duration.max(0.005)));
                // Decay to silence over the note, like the WebAudio envelope.
                tone.set_filter_fadeout();
                let source = tone
                    .amplify(peak)
                    .fade_in(Duration::from_millis(10))
                    .delay(Duration::from_secs_f32(note.start.max(0.0)));
                device.mixer().add(source);
            }
        }
    }
}

fn send(command: Command) -> Result<(), String> {
    let engine = engine().ok_or("No audio output device is available.")?;
    engine
        .sender
        .lock()
        .map_err(|_| "audio engine unavailable".to_string())?
        .send(command)
        .map_err(|_| "audio engine stopped".to_string())
}

pub fn available() -> bool {
    engine().is_some()
}

pub fn wave_from_name(name: &str) -> Function {
    match name {
        "square" => Function::Square,
        "triangle" => Function::Triangle,
        "sawtooth" => Function::Sawtooth,
        _ => Function::Sine,
    }
}

/// Clamp a 0..1 volume coming from the webview.
pub fn clamp_volume(volume: f32) -> f32 {
    if volume.is_finite() {
        volume.clamp(0.0, 1.0)
    } else {
        0.0
    }
}

/// Play a bundled clip once, looped until stopped (`looped`), or looped for
/// `loop_ms` milliseconds.
#[tauri::command]
pub fn sound_clip_play(
    clip: String,
    looped: bool,
    loop_ms: Option<u64>,
    volume: f32,
) -> Result<(), String> {
    let name: &'static str = match clip.as_str() {
        "eat" => "eat",
        "snore" => "snore",
        "slap" => "slap",
        "typing" => "typing",
        _ => return Err(format!("unknown clip \"{clip}\"")),
    };
    let bytes = clip_bytes(name).ok_or("missing clip")?;
    let looping = match (looped, loop_ms) {
        (false, _) => None,
        (true, None) => Some(None),
        (true, Some(ms)) => Some(Some(Duration::from_millis(ms.min(600_000)))),
    };
    send(Command::Clip {
        name,
        bytes,
        looping,
        volume: clamp_volume(volume),
    })
}

#[tauri::command]
pub fn sound_clip_stop(clip: String) -> Result<(), String> {
    send(Command::Stop(clip))
}

/// Play synthesized notes (the short interaction blips).
#[tauri::command]
pub fn sound_tones(notes: Vec<Note>, wave: String, peak: f32) -> Result<(), String> {
    let notes: Vec<Note> = notes
        .into_iter()
        .take(16)
        .filter(|n| n.frequency.is_finite() && (20.0..=20_000.0).contains(&n.frequency))
        .collect();
    send(Command::Tones {
        notes,
        wave: wave_from_name(&wave),
        peak: clamp_volume(peak),
    })
}

/// Sample rate helper kept for tests: SignalGenerator needs a non-zero rate.
#[cfg(test)]
fn rate(hz: u32) -> rodio::SampleRate {
    std::num::NonZero::new(hz).expect("non-zero")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_clip_is_bundled_and_decodes() {
        for name in ["eat", "snore", "slap", "typing"] {
            let bytes = clip_bytes(name).expect("bundled");
            let decoder = Decoder::try_from(Cursor::new(bytes)).expect("decodes as mp3");
            assert!(decoder.sample_rate().get() > 0, "{name} has a sample rate");
        }
        assert!(clip_bytes("nope").is_none());
    }

    #[test]
    fn tones_render_audible_samples() {
        let samples: Vec<f32> = SignalGenerator::new(rate(44_100), 440.0, wave_from_name("square"))
            .take_duration(Duration::from_millis(20))
            .collect();
        assert!(!samples.is_empty());
        assert!(samples.iter().any(|s| s.abs() > 0.5));
    }

    /// Opens the real audio output (silently). Needs a sound server, so
    /// opt-in: `cargo test -- --ignored audio_output`.
    #[test]
    #[ignore = "needs a real audio output device"]
    fn audio_output_opens() {
        assert!(available(), "no audio output device could be opened");
        send(Command::Tones {
            notes: vec![Note {
                frequency: 440.0,
                start: 0.0,
                duration: 0.05,
            }],
            wave: Function::Sine,
            peak: 0.0, // silent
        })
        .expect("engine accepts commands");
    }

    #[test]
    fn volumes_are_clamped() {
        assert_eq!(clamp_volume(2.0), 1.0);
        assert_eq!(clamp_volume(-1.0), 0.0);
        assert_eq!(clamp_volume(f32::NAN), 0.0);
    }

    #[test]
    fn unknown_waves_fall_back_to_sine() {
        assert!(matches!(wave_from_name("weird"), Function::Sine));
        assert!(matches!(wave_from_name("sawtooth"), Function::Sawtooth));
    }
}
