//! Local SQLite storage owned entirely by the Rust side.
//!
//! The webview never sends SQL: every read and write is a typed command in
//! one of the submodules, inputs are validated here, and multi-step writes
//! run inside transactions. The database file, location and migration
//! history are the same ones the old `tauri-plugin-sql` setup used, so
//! existing installs keep their data.

pub mod characters;
pub mod chat;
pub mod data;
pub mod pet;
pub mod stats;

use std::borrow::Cow;
use std::future::Future;
use std::path::PathBuf;
use std::pin::Pin;

use serde::{Serialize, Serializer};
use sqlx::error::BoxDynError;
use sqlx::migrate::{Migration, MigrationSource, MigrationType, Migrator};
use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
use sqlx::SqlitePool;
use tauri::{AppHandle, Manager, Runtime, State};
use tokio::sync::OnceCell;

/// File name inside the app config directory (where the SQL plugin kept it).
pub const DB_FILE: &str = "cachewraith.db";

/// Lazily opened connection pool shared by every window.
#[derive(Default)]
pub struct Db {
    pool: OnceCell<SqlitePool>,
}

/// Error returned to the frontend. Driver details are logged to stderr and
/// replaced with a plain message; validation errors pass through as-is.
#[derive(Debug)]
pub enum DbError {
    Storage,
    Invalid(String),
}

impl DbError {
    pub fn invalid(message: impl Into<String>) -> Self {
        Self::Invalid(message.into())
    }
}

impl std::fmt::Display for DbError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Storage => f.write_str("The local database could not be read or written."),
            Self::Invalid(message) => f.write_str(message),
        }
    }
}

impl Serialize for DbError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

impl From<sqlx::Error> for DbError {
    fn from(error: sqlx::Error) -> Self {
        eprintln!("[cachewraith:db] {error}");
        Self::Storage
    }
}

impl From<sqlx::migrate::MigrateError> for DbError {
    fn from(error: sqlx::migrate::MigrateError) -> Self {
        eprintln!("[cachewraith:db] migration failed: {error}");
        Self::Storage
    }
}

pub type DbResult<T> = Result<T, DbError>;

/// Migrations embedded in the binary. Version and SQL must stay
/// byte-identical to what shipped before: sqlx checksums the SQL against the
/// `_sqlx_migrations` table of existing databases. `ReversibleUp` matches
/// how `tauri-plugin-sql` registered them.
fn migrations() -> Vec<Migration> {
    [
        (
            1,
            "create initial tables",
            include_str!("../../migrations/0001_init.sql"),
        ),
        (
            2,
            "pet characters and active pet",
            include_str!("../../migrations/0002_pet_characters.sql"),
        ),
    ]
    .into_iter()
    .map(|(version, description, sql)| {
        Migration::new(
            version,
            Cow::Borrowed(description),
            MigrationType::ReversibleUp,
            Cow::Borrowed(sql),
            false,
        )
    })
    .collect()
}

#[derive(Debug)]
struct Embedded(Vec<Migration>);

impl MigrationSource<'static> for Embedded {
    fn resolve(
        self,
    ) -> Pin<Box<dyn Future<Output = Result<Vec<Migration>, BoxDynError>> + Send + 'static>> {
        Box::pin(async move { Ok(self.0) })
    }
}

pub fn db_path<R: Runtime>(app: &AppHandle<R>) -> DbResult<PathBuf> {
    let dir = app.path().app_config_dir().map_err(|error| {
        eprintln!("[cachewraith:db] no app config dir: {error}");
        DbError::Storage
    })?;
    Ok(dir.join(DB_FILE))
}

async fn open(path: PathBuf) -> DbResult<SqlitePool> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|error| {
            eprintln!(
                "[cachewraith:db] could not create {}: {error}",
                dir.display()
            );
            DbError::Storage
        })?;
    }
    let options = SqliteConnectOptions::new()
        .filename(&path)
        .create_if_missing(true)
        .foreign_keys(true);
    let pool = SqlitePoolOptions::new()
        .max_connections(4)
        .connect_with(options)
        .await?;
    Migrator::new(Embedded(migrations()))
        .await?
        .run(&pool)
        .await?;
    Ok(pool)
}

impl Db {
    pub async fn pool<R: Runtime>(&self, app: &AppHandle<R>) -> DbResult<&SqlitePool> {
        let path = db_path(app)?;
        self.pool.get_or_try_init(|| open(path)).await
    }

    #[cfg(test)]
    pub async fn in_memory() -> Self {
        let options = SqliteConnectOptions::new()
            .in_memory(true)
            .foreign_keys(true);
        // One connection: every pooled connection would get its own
        // private in-memory database otherwise.
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await
            .expect("open in-memory db");
        Migrator::new(Embedded(migrations()))
            .await
            .expect("load migrations")
            .run(&pool)
            .await
            .expect("run migrations");
        let db = Self::default();
        db.pool.set(pool).expect("fresh cell");
        db
    }

    #[cfg(test)]
    pub fn test_pool(&self) -> &SqlitePool {
        self.pool.get().expect("pool initialised")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A database created by the old `tauri-plugin-sql` setup (same
    /// migrations, applied by the plugin's own sqlx Migrator) must open
    /// with the new code without checksum errors or data loss.
    #[tokio::test]
    async fn opens_databases_created_by_the_sql_plugin() {
        let path =
            std::env::temp_dir().join(format!("cachewraith-compat-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);
        {
            let options = SqliteConnectOptions::new()
                .filename(&path)
                .create_if_missing(true);
            let legacy = SqlitePoolOptions::new()
                .connect_with(options)
                .await
                .unwrap();
            Migrator::new(Embedded(migrations()))
                .await
                .unwrap()
                .run(&legacy)
                .await
                .unwrap();
            sqlx::query("UPDATE pet_profile SET name = 'Legacy', experience = 225 WHERE id = 1")
                .execute(&legacy)
                .await
                .unwrap();
            legacy.close().await;
        }

        let pool = open(path.clone()).await.expect("reopen legacy db");
        let profile = pet::load_profile(&pool).await.unwrap();
        assert_eq!(profile.name, "Legacy");
        assert_eq!(profile.stats.level, 4);
        let applied: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM _sqlx_migrations")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(applied, 2);
        pool.close().await;
        let _ = std::fs::remove_file(&path);
    }
}

/// Absolute path of the database file, for the Data settings page.
#[tauri::command]
pub fn db_location(app: AppHandle) -> DbResult<String> {
    Ok(db_path(&app)?.display().to_string())
}

/// Convenience for commands: resolve the shared pool from managed state.
pub async fn pool<'r>(db: &State<'r, Db>, app: &AppHandle) -> DbResult<&'r SqlitePool> {
    db.inner().pool(app).await
}
