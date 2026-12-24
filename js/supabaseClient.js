/**
 * Supabase JS v2 client wrapper.
 * Automatically stays in Demo Mode when config placeholders are unchanged.
 * Uses ONLY Supabase JS v2 methods (signInWithPassword, getSession, getUser,
 * signOut, onAuthStateChange).
 */

import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config.js';

const SUPABASE_ESM_URL = 'https://esm.sh/@supabase/supabase-js@2';

let cachedClient = null;
let initPromise = null;

export function isSupabaseConfigured() {
  const url = (SUPABASE_URL || '').trim();
  const key = (SUPABASE_ANON_KEY || '').trim();
  if (!url || !key) return false;
  if (url.includes('YOUR_SUPABASE_URL') || key.includes('YOUR_SUPABASE_ANON_KEY')) {
    return false;
  }
  return url.startsWith('https://') || url.startsWith('http://');
}

export async function getSupabaseClient() {
  if (!isSupabaseConfigured()) {
    return null;
  }
  if (cachedClient) {
    return cachedClient;
  }
  if (!initPromise) {
    initPromise = (async () => {
      // Dynamic ignore comment keeps both zero-build static hosting and Vite builds working cleanly
      const mod = await import(/* @vite-ignore */ SUPABASE_ESM_URL);
      const { createClient } = mod;
      cachedClient = createClient(SUPABASE_URL.trim(), SUPABASE_ANON_KEY.trim(), {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
        },
      });
      return cachedClient;
    })();
  }
  return initPromise;
}

export async function getCurrentSession() {
  const client = await getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client.auth.getSession();
  if (error) return null;
  return data?.session ?? null;
}

export async function getCurrentUser() {
  const client = await getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client.auth.getUser();
  if (error) return null;
  return data?.user ?? null;
}

export async function signInWithEmailPassword(email, password) {
  const client = await getSupabaseClient();
  if (!client) {
    throw new Error('Supabase bağlantısı henüz yapılandırılmamış.');
  }
  return client.auth.signInWithPassword({ email, password });
}

export async function signOutUser() {
  const client = await getSupabaseClient();
  if (!client) return { error: null };
  return client.auth.signOut();
}

export async function subscribeAuthChanges(callback) {
  const client = await getSupabaseClient();
  if (!client) return () => {};
  const { data } = client.auth.onAuthStateChange((event, session) => {
    callback(event, session);
  });
  return () => data?.subscription?.unsubscribe?.();
}
