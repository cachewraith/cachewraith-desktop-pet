/**
 * Conversations and messages, stored by the Rust side
 * (src-tauri/src/db/chat.rs).
 */
import { invoke } from '@tauri-apps/api/core';

export interface ChatMessageRecord {
  id: number;
  conversationId: number;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

/** Get the single active conversation, creating it on first use. */
export function getOrCreateConversation(): Promise<number> {
  return invoke<number>('chat_conversation_current');
}

export function loadMessages(conversationId: number, limit = 200): Promise<ChatMessageRecord[]> {
  return invoke<ChatMessageRecord[]>('chat_messages_load', { conversationId, limit });
}

export function saveMessage(
  conversationId: number,
  role: 'user' | 'assistant',
  content: string
): Promise<number> {
  return invoke<number>('chat_message_save', { conversationId, role, content });
}

export async function clearConversation(conversationId: number): Promise<void> {
  await invoke('chat_conversation_clear', { conversationId });
}

export async function clearAllChatHistory(): Promise<void> {
  await invoke('chat_history_clear');
}
