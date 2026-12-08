/**
 * Readable message from anything thrown. Tauri command rejections arrive as
 * plain strings (the Rust error's Display text), JS failures as Errors.
 */
export function errorMessage(error: unknown, fallback: string): string {
  if (typeof error === 'string' && error.trim()) return error;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}
