//! Pure stat rules applied on every write, so whatever a webview sends is
//! clamped and the level is always derived from experience.
//!
//! Mirrors `src/features/pet/pet.stats.ts` (the pet window's in-memory game
//! loop); keep the two in sync. The unit tests below pin the shared rules.

use serde::{Deserialize, Serialize};

/// Experience needed per level step: 0 xp → 1, 25 → 2, 100 → 3, 225 → 4…
pub const XP_PER_LEVEL_BASE: f64 = 25.0;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PetStats {
    pub happiness: i64,
    pub energy: i64,
    pub hunger: i64,
    pub experience: i64,
    pub level: i64,
}

/// Raw numbers as they arrive over IPC or from an import file.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatsInput {
    pub happiness: f64,
    pub energy: f64,
    pub hunger: f64,
    pub experience: f64,
}

/// Clamp into 0–100 and round half away from zero like `Math.round` does
/// for positive values. NaN becomes 0.
pub fn clamp_stat(value: f64) -> i64 {
    if value.is_nan() {
        return 0;
    }
    value.clamp(0.0, 100.0).round() as i64
}

pub fn level_for_experience(experience: i64) -> i64 {
    let xp = experience.max(0) as f64;
    (xp / XP_PER_LEVEL_BASE).sqrt().floor() as i64 + 1
}

pub fn normalize(input: StatsInput) -> PetStats {
    let experience = if input.experience.is_finite() {
        input.experience.round().max(0.0).min(i64::MAX as f64) as i64
    } else {
        0
    };
    PetStats {
        happiness: clamp_stat(input.happiness),
        energy: clamp_stat(input.energy),
        hunger: clamp_stat(input.hunger),
        experience,
        level: level_for_experience(experience),
    }
}

pub fn mood_for_stats(stats: &PetStats) -> &'static str {
    if stats.hunger >= 85 {
        "hungry"
    } else if stats.energy <= 15 {
        "sleepy"
    } else if stats.happiness >= 75 {
        "happy"
    } else if stats.happiness <= 30 {
        "sad"
    } else {
        "content"
    }
}

/// Moods are short machine words; anything else is replaced with "idle".
pub fn sanitize_mood(mood: &str) -> String {
    let ok = !mood.is_empty()
        && mood.len() <= 24
        && mood.chars().all(|c| c.is_ascii_lowercase() || c == '_');
    if ok {
        mood.to_string()
    } else {
        "idle".to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(h: f64, e: f64, hu: f64, xp: f64) -> StatsInput {
        StatsInput {
            happiness: h,
            energy: e,
            hunger: hu,
            experience: xp,
        }
    }

    #[test]
    fn levels_follow_square_root_curve() {
        assert_eq!(level_for_experience(0), 1);
        assert_eq!(level_for_experience(24), 1);
        assert_eq!(level_for_experience(25), 2);
        assert_eq!(level_for_experience(99), 2);
        assert_eq!(level_for_experience(100), 3);
        assert_eq!(level_for_experience(225), 4);
        assert_eq!(level_for_experience(-50), 1);
    }

    #[test]
    fn normalize_clamps_rounds_and_derives_level() {
        let s = normalize(input(150.0, -3.0, 49.5, 100.4));
        assert_eq!(
            s,
            PetStats {
                happiness: 100,
                energy: 0,
                hunger: 50,
                experience: 100,
                level: 3
            }
        );
    }

    #[test]
    fn normalize_survives_non_finite_input() {
        let s = normalize(input(f64::NAN, f64::INFINITY, f64::NEG_INFINITY, f64::NAN));
        assert_eq!((s.happiness, s.energy, s.hunger), (0, 100, 0));
        assert_eq!((s.experience, s.level), (0, 1));
    }

    #[test]
    fn mood_priorities_match_the_frontend() {
        let mk = |happiness, energy, hunger| PetStats {
            happiness,
            energy,
            hunger,
            experience: 0,
            level: 1,
        };
        assert_eq!(mood_for_stats(&mk(90, 10, 90)), "hungry");
        assert_eq!(mood_for_stats(&mk(90, 10, 10)), "sleepy");
        assert_eq!(mood_for_stats(&mk(80, 50, 10)), "happy");
        assert_eq!(mood_for_stats(&mk(20, 50, 10)), "sad");
        assert_eq!(mood_for_stats(&mk(50, 50, 10)), "content");
    }

    #[test]
    fn moods_are_sanitized() {
        assert_eq!(sanitize_mood("happy"), "happy");
        assert_eq!(sanitize_mood("level_up"), "level_up");
        assert_eq!(sanitize_mood("'); DROP TABLE x; --"), "idle");
        assert_eq!(sanitize_mood(""), "idle");
    }
}
