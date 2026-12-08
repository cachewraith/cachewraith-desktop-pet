//! Pet-character ownership, favourites and the active pet. The active pet
//! id lives on the pet_profile row so switching characters never touches
//! statistics.

use serde::Serialize;
use sqlx::{FromRow, SqlitePool};
use tauri::{AppHandle, State};

use super::{pool, Db, DbError, DbResult};

pub const DEFAULT_PET_ID: &str = "cachewraith";

#[derive(Debug, Clone, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct CharacterState {
    pub id: String,
    /// Stored as 0/1; sqlx decodes SQLite integers into bool.
    pub unlocked: bool,
    pub favorite: bool,
    pub first_selected_at: Option<String>,
    pub last_selected_at: Option<String>,
    pub selection_count: i64,
}

pub async fn load_states(pool: &SqlitePool) -> DbResult<Vec<CharacterState>> {
    Ok(sqlx::query_as::<_, CharacterState>(
        "SELECT id, unlocked, favorite, first_selected_at, last_selected_at, selection_count \
         FROM pet_characters",
    )
    .fetch_all(pool)
    .await?)
}

pub async fn set_favorite(pool: &SqlitePool, pet_id: &str, favorite: bool) -> DbResult<()> {
    let result = sqlx::query(
        "UPDATE pet_characters SET favorite = ?, updated_at = datetime('now') WHERE id = ?",
    )
    .bind(i64::from(favorite))
    .bind(pet_id)
    .execute(pool)
    .await?;
    if result.rows_affected() == 0 {
        return Err(DbError::invalid(format!("Unknown pet \"{pet_id}\".")));
    }
    Ok(())
}

pub async fn unlock_all(pool: &SqlitePool) -> DbResult<()> {
    sqlx::query("UPDATE pet_characters SET unlocked = 1, updated_at = datetime('now')")
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn active_pet(pool: &SqlitePool) -> DbResult<String> {
    let id: Option<String> =
        sqlx::query_scalar("SELECT active_pet_id FROM pet_profile WHERE id = 1")
            .fetch_optional(pool)
            .await?;
    Ok(id
        .filter(|id| !id.is_empty())
        .unwrap_or_else(|| DEFAULT_PET_ID.to_string()))
}

/// Make an unlocked pet the active one and update its usage bookkeeping,
/// atomically.
pub async fn set_active_pet(pool: &SqlitePool, pet_id: &str) -> DbResult<()> {
    let mut tx = pool.begin().await?;
    let unlocked: Option<i64> =
        sqlx::query_scalar("SELECT unlocked FROM pet_characters WHERE id = ?")
            .bind(pet_id)
            .fetch_optional(&mut *tx)
            .await?;
    match unlocked {
        None => return Err(DbError::invalid(format!("Unknown pet \"{pet_id}\"."))),
        Some(0) => return Err(DbError::invalid("That pet is still locked.")),
        Some(_) => {}
    }
    sqlx::query(
        "UPDATE pet_profile SET active_pet_id = ?, updated_at = datetime('now') WHERE id = 1",
    )
    .bind(pet_id)
    .execute(&mut *tx)
    .await?;
    sqlx::query(
        "UPDATE pet_characters \
         SET last_selected_at = datetime('now'), \
             first_selected_at = COALESCE(first_selected_at, datetime('now')), \
             selection_count = selection_count + 1, \
             updated_at = datetime('now') \
         WHERE id = ?",
    )
    .bind(pet_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(())
}

// ---- commands ----

#[tauri::command]
pub async fn characters_load(app: AppHandle, db: State<'_, Db>) -> DbResult<Vec<CharacterState>> {
    load_states(pool(&db, &app).await?).await
}

#[tauri::command]
pub async fn character_set_favorite(
    app: AppHandle,
    db: State<'_, Db>,
    pet_id: String,
    favorite: bool,
) -> DbResult<()> {
    set_favorite(pool(&db, &app).await?, &pet_id, favorite).await
}

/// Developer convenience from the Pet Library; refused in release builds.
#[tauri::command]
pub async fn characters_unlock_all(app: AppHandle, db: State<'_, Db>) -> DbResult<()> {
    if !cfg!(debug_assertions) {
        return Err(DbError::invalid(
            "Unlocking every pet is only available in development builds.",
        ));
    }
    unlock_all(pool(&db, &app).await?).await
}

#[tauri::command]
pub async fn active_pet_get(app: AppHandle, db: State<'_, Db>) -> DbResult<String> {
    active_pet(pool(&db, &app).await?).await
}

#[tauri::command]
pub async fn active_pet_set(app: AppHandle, db: State<'_, Db>, pet_id: String) -> DbResult<()> {
    set_active_pet(pool(&db, &app).await?, &pet_id).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn seeded_states_have_starters_unlocked() {
        let db = Db::in_memory().await;
        let states = load_states(db.test_pool()).await.unwrap();
        assert_eq!(states.len(), 12);
        let ghost = states.iter().find(|s| s.id == DEFAULT_PET_ID).unwrap();
        assert!(ghost.unlocked);
        let owl = states.iter().find(|s| s.id == "rune-owl").unwrap();
        assert!(!owl.unlocked);
    }

    #[tokio::test]
    async fn locked_and_unknown_pets_cannot_become_active() {
        let db = Db::in_memory().await;
        let pool = db.test_pool();
        assert!(set_active_pet(pool, "rune-owl").await.is_err());
        assert!(set_active_pet(pool, "not-a-pet").await.is_err());
        assert_eq!(active_pet(pool).await.unwrap(), DEFAULT_PET_ID);

        set_active_pet(pool, "byte-bunny").await.unwrap();
        assert_eq!(active_pet(pool).await.unwrap(), "byte-bunny");
        let bunny = load_states(pool)
            .await
            .unwrap()
            .into_iter()
            .find(|s| s.id == "byte-bunny")
            .unwrap();
        assert_eq!(bunny.selection_count, 1);
        assert!(bunny.first_selected_at.is_some());
    }

    #[tokio::test]
    async fn favorites_toggle_and_reject_unknown_ids() {
        let db = Db::in_memory().await;
        let pool = db.test_pool();
        set_favorite(pool, "ping-pup", true).await.unwrap();
        assert!(set_favorite(pool, "ghost-of-nothing", true).await.is_err());
    }
}
