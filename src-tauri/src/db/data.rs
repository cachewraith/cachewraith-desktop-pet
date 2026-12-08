//! Backup export/import and the "reset everything" wipe.
//!
//! Imports are untrusted text pasted by the user: they are size-capped,
//! parsed strictly, clamped, and written in a single transaction so a bad
//! file can never leave the profile half-updated.

use serde::Serialize;
use serde_json::{json, Map, Value};
use sqlx::SqlitePool;
use tauri::{AppHandle, State};

use super::pet::{self, NAME_MAX_CHARS};
use super::stats::{self, StatsInput};
use super::{chat, pool, Db, DbError, DbResult};

pub const EXPORT_FORMAT: &str = "cachewraith-export";
pub const EXPORT_VERSION: i64 = 1;
const IMPORT_MAX_BYTES: usize = 64 * 1024;
const STAT_FIELDS: [&str; 4] = ["happiness", "energy", "hunger", "experience"];

/// A validated, clamped import ready to be written.
#[derive(Debug, Clone, PartialEq)]
pub struct ImportedPet {
    pub name: String,
    pub stats: stats::PetStats,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSummary {
    pub name: String,
    pub level: i64,
}

/// Build the export document for a profile (pretty-printed JSON).
pub fn build_export(profile: &pet::PetProfile, exported_at: &str) -> String {
    let name: String = profile.name.trim().chars().take(NAME_MAX_CHARS).collect();
    let doc = json!({
        "format": EXPORT_FORMAT,
        "version": EXPORT_VERSION,
        "exportedAt": exported_at,
        "pet": {
            "name": if name.is_empty() { "CacheWraith".to_string() } else { name },
            "happiness": profile.stats.happiness,
            "energy": profile.stats.energy,
            "hunger": profile.stats.hunger,
            "experience": profile.stats.experience,
        },
    });
    serde_json::to_string_pretty(&doc).unwrap_or_default()
}

fn finite_number(pet: &Map<String, Value>, field: &str) -> DbResult<f64> {
    pet.get(field)
        .and_then(Value::as_f64)
        .filter(|n| n.is_finite())
        .ok_or_else(|| DbError::invalid(format!("The pet field \"{field}\" must be a number.")))
}

/// Strictly validate an export document; values are clamped, not trusted.
pub fn parse_import(text: &str) -> DbResult<ImportedPet> {
    if text.len() > IMPORT_MAX_BYTES {
        return Err(DbError::invalid(
            "This export is too large to be a CacheWraith backup.",
        ));
    }
    let raw: Value =
        serde_json::from_str(text).map_err(|_| DbError::invalid("This is not valid JSON."))?;
    let doc = raw
        .as_object()
        .ok_or_else(|| DbError::invalid("The data must be a JSON object."))?;

    if doc.get("format").and_then(Value::as_str) != Some(EXPORT_FORMAT) {
        return Err(DbError::invalid(
            "This does not look like a CacheWraith export.",
        ));
    }
    let version = doc.get("version").and_then(Value::as_f64);
    if !matches!(version, Some(v) if v.is_finite() && (1.0..=EXPORT_VERSION as f64).contains(&v)) {
        let shown = doc
            .get("version")
            .map(Value::to_string)
            .unwrap_or_else(|| "undefined".into());
        return Err(DbError::invalid(format!(
            "Unsupported export version: {shown}."
        )));
    }
    let pet = doc
        .get("pet")
        .and_then(Value::as_object)
        .ok_or_else(|| DbError::invalid("The export is missing pet data."))?;

    let name = match pet.get("name").and_then(Value::as_str) {
        Some(name) if !name.trim().is_empty() => pet::clean_name(name)?,
        _ => return Err(DbError::invalid("The pet name is missing or empty.")),
    };
    let mut values = [0.0; 4];
    for (slot, field) in values.iter_mut().zip(STAT_FIELDS) {
        *slot = finite_number(pet, field)?;
    }
    let [happiness, energy, hunger, experience] = values;
    Ok(ImportedPet {
        name,
        stats: stats::normalize(StatsInput {
            happiness,
            energy,
            hunger,
            experience,
        }),
    })
}

pub async fn export(pool: &SqlitePool) -> DbResult<String> {
    let profile = pet::load_profile(pool).await?;
    let now: String = sqlx::query_scalar("SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now')")
        .fetch_one(pool)
        .await?;
    Ok(build_export(&profile, &now))
}

pub async fn import(pool: &SqlitePool, text: &str) -> DbResult<ImportSummary> {
    let imported = parse_import(text)?;
    let s = imported.stats;
    let mut tx = pool.begin().await?;
    sqlx::query("UPDATE pet_profile SET name = ?, updated_at = datetime('now') WHERE id = 1")
        .bind(&imported.name)
        .execute(&mut *tx)
        .await?;
    pet::save_stats(
        &mut *tx,
        StatsInput {
            happiness: s.happiness as f64,
            energy: s.energy as f64,
            hunger: s.hunger as f64,
            experience: s.experience as f64,
        },
        stats::mood_for_stats(&s),
    )
    .await?;
    tx.commit().await?;
    Ok(ImportSummary {
        name: imported.name,
        level: s.level,
    })
}

/// Delete chats and activities and reset the pet, all or nothing.
pub async fn wipe(pool: &SqlitePool) -> DbResult<()> {
    let mut tx = pool.begin().await?;
    chat::clear_all(&mut tx).await?;
    pet::clear_activities(&mut *tx).await?;
    pet::reset_progress(&mut *tx).await?;
    tx.commit().await?;
    Ok(())
}

// ---- commands ----

#[tauri::command]
pub async fn data_export(app: AppHandle, db: State<'_, Db>) -> DbResult<String> {
    export(pool(&db, &app).await?).await
}

#[tauri::command]
pub async fn data_import(
    app: AppHandle,
    db: State<'_, Db>,
    text: String,
) -> DbResult<ImportSummary> {
    import(pool(&db, &app).await?, &text).await
}

#[tauri::command]
pub async fn data_wipe(app: AppHandle, db: State<'_, Db>) -> DbResult<()> {
    wipe(pool(&db, &app).await?).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn valid() -> Value {
        json!({
            "format": EXPORT_FORMAT,
            "version": 1,
            "exportedAt": "2026-12-08T00:00:00.000Z",
            "pet": { "name": "Wisp", "happiness": 60, "energy": 70, "hunger": 30, "experience": 100 }
        })
    }

    fn err(text: &str) -> String {
        parse_import(text).unwrap_err().to_string()
    }

    #[test]
    fn accepts_a_valid_export_and_derives_the_level() {
        let pet = parse_import(&valid().to_string()).unwrap();
        assert_eq!(pet.name, "Wisp");
        assert_eq!(pet.stats.level, 3);
    }

    #[test]
    fn rejects_malformed_json_and_non_objects() {
        assert_eq!(err("{oops"), "This is not valid JSON.");
        assert_eq!(err("[1,2]"), "The data must be a JSON object.");
    }

    #[test]
    fn rejects_wrong_format_and_future_versions() {
        let other = json!({ "format": "other", "version": 1, "pet": {} });
        assert!(err(&other.to_string()).contains("CacheWraith export"));
        let mut future = valid();
        future["version"] = json!(99);
        assert_eq!(err(&future.to_string()), "Unsupported export version: 99.");
    }

    #[test]
    fn rejects_non_numeric_stats_by_name() {
        let mut data = valid();
        data["pet"]["happiness"] = json!("high");
        assert!(err(&data.to_string()).contains("happiness"));
    }

    #[test]
    fn rejects_missing_pet_and_empty_names() {
        let missing = json!({ "format": EXPORT_FORMAT, "version": 1 });
        assert_eq!(err(&missing.to_string()), "The export is missing pet data.");
        let mut data = valid();
        data["pet"]["name"] = json!("   ");
        assert_eq!(err(&data.to_string()), "The pet name is missing or empty.");
    }

    #[test]
    fn clamps_out_of_range_values_and_trims_names() {
        let mut data = valid();
        data["pet"]["hunger"] = json!(4000);
        data["pet"]["energy"] = json!(-5);
        data["pet"]["experience"] = json!(101.6);
        data["pet"]["name"] = json!("  Spooky  ");
        let pet = parse_import(&data.to_string()).unwrap();
        assert_eq!(pet.name, "Spooky");
        assert_eq!((pet.stats.hunger, pet.stats.energy), (100, 0));
        assert_eq!(pet.stats.experience, 102);
    }

    #[test]
    fn rejects_oversized_input() {
        let huge = format!("\"{}\"", "a".repeat(IMPORT_MAX_BYTES));
        assert!(err(&huge).contains("too large"));
    }

    #[tokio::test]
    async fn export_import_round_trip_is_atomic() {
        let db = Db::in_memory().await;
        let pool = db.test_pool();
        let summary = import(pool, &valid().to_string()).await.unwrap();
        assert_eq!((summary.name.as_str(), summary.level), ("Wisp", 3));

        let exported: Value = serde_json::from_str(&export(pool).await.unwrap()).unwrap();
        assert_eq!(exported["pet"]["name"], "Wisp");
        assert_eq!(exported["pet"]["experience"], 100);
        assert!(exported["exportedAt"].as_str().unwrap().ends_with('Z'));

        // A rejected import must not touch the profile.
        let mut bad = valid();
        bad["pet"]["name"] = json!("Changed");
        bad["pet"]["energy"] = json!(null);
        assert!(import(pool, &bad.to_string()).await.is_err());
        assert_eq!(pet::load_profile(pool).await.unwrap().name, "Wisp");
    }

    #[tokio::test]
    async fn wipe_resets_profile_and_history() {
        let db = Db::in_memory().await;
        let pool = db.test_pool();
        import(pool, &valid().to_string()).await.unwrap();
        let conv = chat::current_conversation(pool).await.unwrap();
        chat::save_message(pool, conv, "user", "hi").await.unwrap();
        pet::log_activity(pool, "feed", None, 5).await.unwrap();

        wipe(pool).await.unwrap();
        let profile = pet::load_profile(pool).await.unwrap();
        assert_eq!(profile.stats.experience, 0);
        let rows: i64 = sqlx::query_scalar(
            "SELECT (SELECT COUNT(*) FROM messages) + (SELECT COUNT(*) FROM activities)",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        assert_eq!(rows, 0);
    }
}
