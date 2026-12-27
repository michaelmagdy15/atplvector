import { createClient, SupabaseClient } from '@supabase/supabase-js';

export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://rqipavhpahuzrkzmhptl.supabase.co';

export const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  'sb_publishable_xgdby-8QpZT9o81og9ibLQ_6Dd2dDuU';

// Global token getter bound by Clerk in App.tsx
let clerkTokenGetter: (() => Promise<string | null>) | null = null;
let currentClerkUserId: string | null = null;
let supabaseSyncDisabled = false;

export function bindClerkToSupabase(
  userId: string | null,
  getToken: (() => Promise<string | null>) | null
) {
  currentClerkUserId = userId;
  clerkTokenGetter = getToken;
  if (!userId) {
    supabaseSyncDisabled = false;
  }
}

export function getActiveSupabaseUserId(): string | null {
  return currentClerkUserId;
}

export function hasClerkSession(): boolean {
  return Boolean(currentClerkUserId && clerkTokenGetter);
}

export async function getClerkSessionToken(): Promise<string | null> {
  if (!clerkTokenGetter) return null;
  try {
    return await clerkTokenGetter();
  } catch {
    return null;
  }
}

export function isSupabaseSyncAvailable(): boolean {
  return Boolean(currentClerkUserId && clerkTokenGetter && !supabaseSyncDisabled);
}

/**
 * Mark cloud sync paused for this session if Supabase Third-Party Auth
 * (Clerk provider) hasn't been toggled on in the Supabase dashboard yet.
 */
export function handleSupabaseAuthError(err: any): boolean {
  const msg = String(err?.message || err || '');
  const code = String(err?.code || '');
  if (
    code === '42501' ||
    msg.includes('No suitable key') ||
    msg.includes('JWSError') ||
    msg.includes('JWT') ||
    msg.includes('401') ||
    msg.includes('Unauthorized')
  ) {
    if (!supabaseSyncDisabled) {
      supabaseSyncDisabled = true;
      console.info(
        'Supabase cloud sync paused (enable Clerk as a Third-Party Auth provider in Supabase Dashboard to turn on cross-device sync — using localStorage).'
      );
    }
    return true;
  }
  return false;
}

export const supabase: SupabaseClient = createClient(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    accessToken: async () => {
      if (!clerkTokenGetter) return null;
      try {
        return await clerkTokenGetter();
      } catch {
        return null;
      }
    },
  }
);

export interface DrillCloudPayload {
  masteryMap: Record<string, number>;
  meta: {
    target?: 1 | 2;
    streak?: number;
    bestStreak?: number;
    retryIds?: string[];
    updatedAt?: number;
  };
}

export async function ensureSupabaseProfile(
  userId: string,
  email: string,
  fullName?: string
): Promise<void> {
  if (!isSupabaseSyncAvailable()) return;
  const { error } = await supabase.from('profiles').upsert(
    {
      id: userId,
      email: email || null,
      full_name: fullName || null,
      last_active_at: new Date().toISOString(),
      is_online: true,
    },
    { onConflict: 'id', ignoreDuplicates: false }
  );
  if (error) {
    if (!handleSupabaseAuthError(error)) {
      console.warn('Supabase profile upsert skipped:', error.message);
    }
  }
}

export async function syncStudyTimeToSupabase(
  userId: string,
  studySeconds: number,
  dailyStudyData?: Record<string, number>
): Promise<void> {
  if (!isSupabaseSyncAvailable()) return;
  const patch: Record<string, unknown> = {
    study_seconds: studySeconds,
    last_active_at: new Date().toISOString(),
    is_online: true,
  };
  if (dailyStudyData) {
    patch.daily_study_data = dailyStudyData;
  }
  const { error } = await supabase.from('profiles').update(patch).eq('id', userId);
  if (error) {
    if (!handleSupabaseAuthError(error)) {
      console.warn('Supabase study time sync skipped:', error.message);
    }
  }
}

export async function loadDrillProgressFromSupabase(
  mode: string
): Promise<DrillCloudPayload | null> {
  const uid = currentClerkUserId;
  if (!uid || !isSupabaseSyncAvailable()) return null;
  const { data, error } = await supabase
    .from('faa_drill_progress')
    .select('mastery_map, meta, updated_at')
    .eq('user_id', uid)
    .eq('mode', mode)
    .maybeSingle();

  if (error) {
    if (!handleSupabaseAuthError(error)) {
      console.warn('Supabase drill load skipped:', error.message);
    }
    return null;
  }
  if (!data) return null;
  return {
    masteryMap: (data.mastery_map as Record<string, number>) || {},
    meta: (data.meta as DrillCloudPayload['meta']) || {},
  };
}

export async function saveDrillProgressToSupabase(
  mode: string,
  payload: DrillCloudPayload
): Promise<void> {
  const uid = currentClerkUserId;
  if (!uid || !isSupabaseSyncAvailable()) return;
  const { error } = await supabase.from('faa_drill_progress').upsert(
    {
      user_id: uid,
      mode,
      mastery_map: payload.masteryMap,
      meta: payload.meta,
    },
    { onConflict: 'user_id,mode' }
  );
  if (error) {
    if (!handleSupabaseAuthError(error)) {
      console.warn('Supabase drill save skipped:', error.message);
    }
  }
}

// Reserved mode row in faa_drill_progress that stores the complete FAA progress snapshot
// (tracker stats, chapter answers, bookmarks, saved quiz sessions, drill mastery/meta).
export const FAA_PROGRESS_SNAPSHOT_MODE = '__faa_progress_v1__';

export interface FaaCloudSnapshot {
  data: Record<string, string>;
  updatedAt: number;
}

export async function loadFaaProgressFromSupabase(): Promise<FaaCloudSnapshot | null> {
  const uid = currentClerkUserId;
  if (!uid || !isSupabaseSyncAvailable()) return null;
  const { data, error } = await supabase
    .from('faa_drill_progress')
    .select('mastery_map, meta, updated_at')
    .eq('user_id', uid)
    .eq('mode', FAA_PROGRESS_SNAPSHOT_MODE)
    .maybeSingle();

  if (error) {
    if (!handleSupabaseAuthError(error)) {
      console.warn('Supabase FAA progress load skipped:', error.message);
    }
    return null;
  }
  if (!data) return null;
  const map = data.mastery_map && typeof data.mastery_map === 'object' ? data.mastery_map : {};
  const snapshotData: Record<string, string> = {};
  for (const [k, v] of Object.entries(map as Record<string, unknown>)) {
    if (typeof v === 'string') snapshotData[k] = v;
  }
  const meta = (data.meta || {}) as any;
  const updatedAt = Number(meta.updatedAt) || (data.updated_at ? Date.parse(data.updated_at) : 0) || 0;
  return { data: snapshotData, updatedAt };
}

export async function saveFaaProgressToSupabase(
  data: Record<string, string>,
  updatedAt: number = Date.now()
): Promise<boolean> {
  const uid = currentClerkUserId;
  if (!uid || !isSupabaseSyncAvailable()) return false;
  const { error } = await supabase.from('faa_drill_progress').upsert(
    {
      user_id: uid,
      mode: FAA_PROGRESS_SNAPSHOT_MODE,
      mastery_map: data,
      meta: { updatedAt, version: 1 },
    },
    { onConflict: 'user_id,mode' }
  );
  if (error) {
    if (!handleSupabaseAuthError(error)) {
      console.warn('Supabase FAA progress save skipped:', error.message);
    }
    return false;
  }
  return true;
}
