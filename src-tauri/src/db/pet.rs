//! The single pet profile row and the activity log.

use serde::Serialize;
use sqlx::{FromRow, SqlitePool};
use tauri::{AppHandle, State};

use super::stats::{self, PetStats, StatsInput};
use super::{pool, Db, DbError, DbResult};

pub const NAME_MAX_CHARS: usize = 40;
const DEFAULT_NAME: &str = "CacheWraith";
const ACTIVITY_TYPES: [&str; 5] = ["feed", "pet", "chat", "level_up", "reset"];
const DETAILS_MAX_CHARS: usize = 200;

#[derive(Debug, FromRow)]
struct ProfileRow {
    id: i64,
    name: String,
    mood: String,
    happiness: i64,
    energy: i64,
    hunger: i64,
    experience: i64,
    created_at: String,
    updated_at: String,
    last_interaction_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PetProfile {
    pub id: i64,
    pub name: String,
    pub mood: String,
    #[serde(flatten)]
    pub stats: PetStats,
    pub created_at: String,
    pub updated_at: String,
    pub last_interaction_at: Option<String>,
}

impl From<ProfileRow> for PetProfile {
    fn from(row: ProfileRow) -> Self {
        let stats = stats::normalize(StatsInput {
            happiness: row.happiness as f64,
            energy: row.energy as f64,
            hunger: row.hunger as f64,
            experience: row.experience as f64,
        });
        // The stored level column is ignored: it is always re-derived from XP.
        let name = if row.name.trim().is_empty() {
            DEFAULT_NAME.to_string()
        } else {
            row.name
        };
        Self {
            id: row.id,
            name,
            mood: row.mood,
            stats,
            created_at: row.created_at,
            updated_at: row.updated_at,
            last_interaction_at: row.last_interaction_at,
        }
    }
}

/// Trim and cap a user-supplied pet name; empty names are rejected.
pub fn clean_name(name: &str) -> DbResult<String> {
    let trimmed: String = name.trim().chars().take(NAME_MAX_CHARS).collect();
    let trimmed = trimmed.trim_end().to_string();
    if trimmed.is_empty() {
        Err(DbError::invalid("The pet name cannot be empty."))
    } else {
        Ok(trimmed)
    }
}

pub async fn load_profile(pool: &SqlitePool) -> DbResult<PetProfile> {
    const SELECT: &str = "SELECT id, name, mood, happiness, energy, hunger, experience, \
                          created_at, updated_at, last_interaction_at FROM pet_profile WHERE id = 1";
    if let Some(row) = sqlx::query_as::<_, ProfileRow>(SELECT)
        .fetch_optional(pool)
        .await?
    {
        return Ok(row.into());
    }
    // The migration seeds the row; recreate it if something deleted it.
    eprintln!("[cachewraith:db] pet profile missing, recreating");
    sqlx::query("INSERT OR IGNORE INTO pet_profile (id, name) VALUES (1, ?)")
        .bind(DEFAULT_NAME)
        .execute(pool)
        .await?;
    Ok(sqlx::query_as::<_, ProfileRow>(SELECT)
        .fetch_one(pool)
        .await?
        .into())
}

pub async fn rename(pool: &SqlitePool, name: &str) -> DbResult<()> {
    let name = clean_name(name)?;
    sqlx::query("UPDATE pet_profile SET name = ?, updated_at = datetime('now') WHERE id = 1")
        .bind(name)
        .execute(pool)
        .await?;
    Ok(())
}

/// Store stats after clamping them and deriving the level from XP.
pub async fn save_stats(
    executor: impl sqlx::SqliteExecutor<'_>,
    input: StatsInput,
    mood: &str,
) -> DbResult<PetStats> {
    let s = stats::normalize(input);
    sqlx::query(
        "UPDATE pet_profile SET happiness = ?, energy = ?, hunger = ?, experience = ?, level = ?, \
         mood = ?, updated_at = datetime('now') WHERE id = 1",
    )
    .bind(s.happiness)
    .bind(s.energy)
    .bind(s.hunger)
    .bind(s.experience)
    .bind(s.level)
    .bind(stats::sanitize_mood(mood))
    .execute(executor)
    .await?;
    Ok(s)
}

pub async fn touch_interaction(pool: &SqlitePool) -> DbResult<()> {
    sqlx::query("UPDATE pet_profile SET last_interaction_at = datetime('now') WHERE id = 1")
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn reset_progress(executor: impl sqlx::SqliteExecutor<'_>) -> DbResult<()> {
    sqlx::query(
        "UPDATE pet_profile SET mood = 'idle', happiness = 70, energy = 80, hunger = 20, \
         experience = 0, level = 1, updated_at = datetime('now'), last_interaction_at = NULL \
         WHERE id = 1",
    )
    .execute(executor)
    .await?;
    Ok(())
}

pub async fn log_activity(
    pool: &SqlitePool,
    activity_type: &str,
    details: Option<&str>,
    experience_awarded: i64,
) -> DbResult<()> {
    if !ACTIVITY_TYPES.contains(&activity_type) {
        return Err(DbError::invalid(format!(
            "Unknown activity type \"{activity_type}\"."
        )));
    }
    let details: Option<String> = details.map(|d| d.chars().take(DETAILS_MAX_CHARS).collect());
    sqlx::query(
        "INSERT INTO activities (activity_type, details, experience_awarded) VALUES (?, ?, ?)",
    )
    .bind(activity_type)
    .bind(details)
    .bind(experience_awarded.clamp(0, 1_000))
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn clear_activities(executor: impl sqlx::SqliteExecutor<'_>) -> DbResult<()> {
    sqlx::query("DELETE FROM activities")
        .execute(executor)
        .await?;
    Ok(())
}

// ---- commands ----

#[tauri::command]
pub async fn pet_profile_load(app: AppHandle, db: State<'_, Db>) -> DbResult<PetProfile> {
    load_profile(pool(&db, &app).await?).await
}

#[tauri::command]
pub async fn pet_profile_rename(app: AppHandle, db: State<'_, Db>, name: String) -> DbResult<()> {
    rename(pool(&db, &app).await?, &name).await
}

#[tauri::command]
pub async fn pet_stats_save(
    app: AppHandle,
    db: State<'_, Db>,
    stats: StatsInput,
    mood: String,
) -> DbResult<PetStats> {
    save_stats(pool(&db, &app).await?, stats, &mood).await
}

#[tauri::command]
pub async fn pet_touch_interaction(app: AppHandle, db: State<'_, Db>) -> DbResult<()> {
    touch_interaction(pool(&db, &app).await?).await
}

#[tauri::command]
pub async fn pet_progress_reset(app: AppHandle, db: State<'_, Db>) -> DbResult<()> {
    reset_progress(pool(&db, &app).await?).await
}

#[tauri::command]
pub async fn activity_log(
    app: AppHandle,
    db: State<'_, Db>,
    activity_type: String,
    details: Option<String>,
    experience_awarded: i64,
) -> DbResult<()> {
    log_activity(
        pool(&db, &app).await?,
        &activity_type,
        details.as_deref(),
        experience_awarded,
    )
    .await
}

#[tauri::command]
pub async fn activity_clear(app: AppHandle, db: State<'_, Db>) -> DbResult<()> {
    clear_activities(pool(&db, &app).await?).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn profile_is_seeded_and_round_trips_stats() {
        let db = Db::in_memory().await;
        let pool = db.test_pool();
        let profile = load_profile(pool).await.unwrap();
        assert_eq!(profile.name, "CacheWraith");
        assert_eq!(profile.stats.level, 1);

        let saved = save_stats(
            pool,
            StatsInput {
                happiness: 250.0,
                energy: 40.0,
                hunger: -5.0,
                experience: 130.0,
            },
            "happy",
        )
        .await
        .unwrap();
        assert_eq!((saved.happiness, saved.hunger, saved.level), (100, 0, 3));

        let reloaded = load_profile(pool).await.unwrap();
        assert_eq!(reloaded.stats, saved);
        assert_eq!(reloaded.mood, "happy");
    }

    #[tokio::test]
    async fn names_are_trimmed_capped_and_never_empty() {
        let db = Db::in_memory().await;
        let pool = db.test_pool();
        rename(pool, "   Boo   ").await.unwrap();
        assert_eq!(load_profile(pool).await.unwrap().name, "Boo");

        rename(pool, &"x".repeat(80)).await.unwrap();
        assert_eq!(load_profile(pool).await.unwrap().name.chars().count(), 40);

        assert!(rename(pool, "   ").await.is_err());
    }

    #[tokio::test]
    async fn unknown_activity_types_are_rejected() {
        let db = Db::in_memory().await;
        let pool = db.test_pool();
        log_activity(pool, "feed", Some("snack"), 5).await.unwrap();
        assert!(log_activity(pool, "hack", None, 9_999).await.is_err());
    }
}
