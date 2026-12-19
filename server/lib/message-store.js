import { database } from './supabase.js';
import { readFile, writeFile } from 'node:fs/promises';

const memoryMessages = [];
const mode = process.env.DATABASE_MODE ?? 'supabase';

export function storageIsConfigured() {
  return mode === 'memory' || mode === 'file' || mode === 'error' || Boolean(database);
}

async function fileMessages() {
  try {
    return JSON.parse(await readFile(process.env.DATABASE_FILE, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

export async function recentMessages(room, limit = 50) {
  if (mode === 'error') throw new Error('Intentional test database failure');
  if (mode === 'memory') {
    return memoryMessages
      .filter(message => message.room === room)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .slice(-limit);
  }
  if (mode === 'file') {
    return (await fileMessages())
      .filter(message => message.room === room)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .slice(-limit);
  }
  if (!database) throw new Error('Supabase is not configured');

  const { data, error } = await database
    .from('messages')
    .select('id, room, sender_name, content, created_at')
    .eq('room', room)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return data.reverse();
}

export async function saveMessage(row) {
  if (mode === 'error') throw new Error('Intentional test database failure');
  if (mode === 'memory') {
    if (memoryMessages.some(message => message.id === row.id)) {
      throw Object.assign(new Error('Duplicate message'), { code: '23505' });
    }
    memoryMessages.push(row);
    return row;
  }
  if (mode === 'file') {
    const messages = await fileMessages();
    if (messages.some(message => message.id === row.id)) {
      throw Object.assign(new Error('Duplicate message'), { code: '23505' });
    }
    messages.push(row);
    await writeFile(process.env.DATABASE_FILE, JSON.stringify(messages), 'utf8');
    return row;
  }
  if (!database) throw new Error('Supabase is not configured');

  const { data, error } = await database
    .from('messages')
    .insert(row)
    .select('id, room, sender_name, content, created_at')
    .single();
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return data;
}
