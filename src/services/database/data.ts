/**
 * Backup and maintenance commands for the Data settings page. Parsing,
 * validation and the all-or-nothing writes happen on the Rust side
 * (src-tauri/src/db/data.rs).
 */
import { invoke } from '@tauri-apps/api/core';

export interface ImportSummary {
  name: string;
  level: number;
}

/** Pretty-printed JSON snapshot of the pet. */
export function exportPetData(): Promise<string> {
  return invoke<string>('data_export');
}

/** Validate and apply an export; rejects with a readable reason. */
export function importPetData(text: string): Promise<ImportSummary> {
  return invoke<ImportSummary>('data_import', { text });
}

/** Delete chats and activities and reset pet progress in one transaction. */
export async function wipeAllData(): Promise<void> {
  await invoke('data_wipe');
}

export function databaseLocation(): Promise<string> {
  return invoke<string>('db_location');
}
