//! Conversations and chat messages.

use serde::Serialize;
use sqlx::{FromRow, SqlitePool};
use tauri::{AppHandle, State};

use super::{pool, Db, DbError, DbResult};

const DEFAULT_TITLE: &str = "Chat with CacheWraith";
/// Generous cap so a pasted wall of text cannot bloat the database.
pub const MESSAGE_MAX_CHARS: usize = 20_000;
const LOAD_LIMIT_MAX: i64 = 500;

#[derive(Debug, Clone, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessage {
    pub id: i64,
    pub conversation_id: i64,
    pub role: String,
    pub content: String,
    pub created_at: String,
}

/// The single active conversation, created on first use.
pub async fn current_conversation(pool: &SqlitePool) -> DbResult<i64> {
    let existing: Option<i64> =
        sqlx::query_scalar("SELECT id FROM conversations ORDER BY id DESC LIMIT 1")
            .fetch_optional(pool)
            .await?;
    if let Some(id) = existing {
        return Ok(id);
    }
    let result = sqlx::query("INSERT INTO conversations (title) VALUES (?)")
        .bind(DEFAULT_TITLE)
        .execute(pool)
        .await?;
    Ok(result.last_insert_rowid())
}

/// The newest `limit` messages of a conversation, oldest first.
pub async fn load_messages(
    pool: &SqlitePool,
    conversation_id: i64,
    limit: i64,
) -> DbResult<Vec<ChatMessage>> {
    Ok(sqlx::query_as::<_, ChatMessage>(
        "SELECT id, conversation_id, role, content, created_at FROM ( \
           SELECT * FROM messages \
           WHERE conversation_id = ? AND role IN ('user', 'assistant') \
           ORDER BY id DESC LIMIT ? \
         ) ORDER BY id ASC",
    )
    .bind(conversation_id)
    .bind(limit.clamp(1, LOAD_LIMIT_MAX))
    .fetch_all(pool)
    .await?)
}

/// Insert a message and bump the conversation in one transaction.
pub async fn save_message(
    pool: &SqlitePool,
    conversation_id: i64,
    role: &str,
    content: &str,
) -> DbResult<i64> {
    if role != "user" && role != "assistant" {
        return Err(DbError::invalid(format!(
            "Unknown message role \"{role}\"."
        )));
    }
    let content: String = content.chars().take(MESSAGE_MAX_CHARS).collect();
    let mut tx = pool.begin().await?;
    let id = sqlx::query("INSERT INTO messages (conversation_id, role, content) VALUES (?, ?, ?)")
        .bind(conversation_id)
        .bind(role)
        .bind(content)
        .execute(&mut *tx)
        .await?
        .last_insert_rowid();
    sqlx::query("UPDATE conversations SET updated_at = datetime('now') WHERE id = ?")
        .bind(conversation_id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(id)
}

pub async fn clear_conversation(pool: &SqlitePool, conversation_id: i64) -> DbResult<()> {
    sqlx::query("DELETE FROM messages WHERE conversation_id = ?")
        .bind(conversation_id)
        .execute(pool)
        .await?;
    Ok(())
}

/// Every message and conversation, on the caller's connection/transaction.
pub async fn clear_all(conn: &mut sqlx::SqliteConnection) -> DbResult<()> {
    sqlx::query("DELETE FROM messages")
        .execute(&mut *conn)
        .await?;
    sqlx::query("DELETE FROM conversations")
        .execute(&mut *conn)
        .await?;
    Ok(())
}

// ---- commands ----

#[tauri::command]
pub async fn chat_conversation_current(app: AppHandle, db: State<'_, Db>) -> DbResult<i64> {
    current_conversation(pool(&db, &app).await?).await
}

#[tauri::command]
pub async fn chat_messages_load(
    app: AppHandle,
    db: State<'_, Db>,
    conversation_id: i64,
    limit: Option<i64>,
) -> DbResult<Vec<ChatMessage>> {
    load_messages(
        pool(&db, &app).await?,
        conversation_id,
        limit.unwrap_or(200),
    )
    .await
}

#[tauri::command]
pub async fn chat_message_save(
    app: AppHandle,
    db: State<'_, Db>,
    conversation_id: i64,
    role: String,
    content: String,
) -> DbResult<i64> {
    save_message(pool(&db, &app).await?, conversation_id, &role, &content).await
}

#[tauri::command]
pub async fn chat_conversation_clear(
    app: AppHandle,
    db: State<'_, Db>,
    conversation_id: i64,
) -> DbResult<()> {
    clear_conversation(pool(&db, &app).await?, conversation_id).await
}

#[tauri::command]
pub async fn chat_history_clear(app: AppHandle, db: State<'_, Db>) -> DbResult<()> {
    let mut tx = pool(&db, &app).await?.begin().await?;
    clear_all(&mut tx).await?;
    tx.commit().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn messages_round_trip_in_order_with_limit() {
        let db = Db::in_memory().await;
        let pool = db.test_pool();
        let conv = current_conversation(pool).await.unwrap();
        assert_eq!(current_conversation(pool).await.unwrap(), conv);

        for i in 0..5 {
            let role = if i % 2 == 0 { "user" } else { "assistant" };
            save_message(pool, conv, role, &format!("m{i}"))
                .await
                .unwrap();
        }
        let last3: Vec<String> = load_messages(pool, conv, 3)
            .await
            .unwrap()
            .into_iter()
            .map(|m| m.content)
            .collect();
        assert_eq!(last3, ["m2", "m3", "m4"]);
    }

    #[tokio::test]
    async fn rejects_system_role_and_caps_length() {
        let db = Db::in_memory().await;
        let pool = db.test_pool();
        let conv = current_conversation(pool).await.unwrap();
        assert!(save_message(pool, conv, "system", "be evil").await.is_err());

        save_message(pool, conv, "user", &"a".repeat(MESSAGE_MAX_CHARS + 50))
            .await
            .unwrap();
        let saved = load_messages(pool, conv, 1).await.unwrap();
        assert_eq!(saved[0].content.len(), MESSAGE_MAX_CHARS);
    }

    #[tokio::test]
    async fn clear_all_removes_everything() {
        let db = Db::in_memory().await;
        let pool = db.test_pool();
        let conv = current_conversation(pool).await.unwrap();
        save_message(pool, conv, "user", "hi").await.unwrap();
        let mut tx = pool.begin().await.unwrap();
        clear_all(&mut tx).await.unwrap();
        tx.commit().await.unwrap();
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM conversations")
            .fetch_one(pool)
            .await
            .unwrap();
        assert_eq!(count, 0);
    }
}
