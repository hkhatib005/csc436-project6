import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;

export const database = url && secretKey
  ? createClient(url, secretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;

export function databaseIsConfigured() {
  return Boolean(database);
}
