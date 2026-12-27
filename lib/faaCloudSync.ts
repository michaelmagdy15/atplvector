import { getClerkSessionToken, hasClerkSession } from './supabase';

const FAA_PROGRESS_ENDPOINT = '/api/faa-progress';

const cloudSyncAvailable = (): boolean => hasClerkSession();

const isFaaProgressKey = (key: string): boolean =>
  key.startsWith('faa_') ||
  key === 'atpl_faa_progress' ||
  key.endsWith('_atpl_faa_progress') ||
  key === 'atpl_faa_bookmarks' ||
  key.startsWith('atpl_faa_bookmarks');

async function loadCloudFaaProgress(): Promise<{ data: Record<string, string>; updatedAt: number } | null> {
  if (!cloudSyncAvailable()) return null;
  const token = await getClerkSessionToken();
  if (!token) return null;
  const res = await fetch(FAA_PROGRESS_ENDPOINT, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`FAA cloud load failed: ${res.status}`);
  const json: any = await res.json();
  if (!json || json.data === null || json.data === undefined) return null;
  const data: Record<string, string> = {};
  if (json.data && typeof json.data === 'object') {
    for (const [k, v] of Object.entries(json.data)) {
      if (typeof v === 'string') data[k] = v;
    }
  }
  return { data, updatedAt: Number(json.updatedAt) || 0 };
}

async function saveCloudFaaProgress(data: Record<string, string>, updatedAt: number): Promise<boolean> {
  if (!cloudSyncAvailable()) return false;
  const token = await getClerkSessionToken();
  if (!token) return false;
  const res = await fetch(FAA_PROGRESS_ENDPOINT, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ data, updatedAt }),
  });
  if (!res.ok) {
    if (res.status !== 401) console.warn('FAA cloud save failed:', res.status);
    return false;
  }
  return true;
}

export function collectFaaProgressSnapshot(): Record<string, string> {
  const data: Record<string, string> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !isFaaProgressKey(key)) continue;
      const val = localStorage.getItem(key);
      if (val !== null) data[key] = val;
    }
  } catch { /* ignore */ }
  return data;
}

const parseJson = (raw: string | undefined): any => {
  if (raw === undefined) return undefined;
  try { return JSON.parse(raw); } catch { return undefined; }
};

const unionArrays = (a: any, b: any): any[] => {
  const out: any[] = [];
  const seen = new Set<string>();
  for (const arr of [b, a]) { // prefer local order, include remote extras
    if (!Array.isArray(arr)) continue;
    for (const item of arr) {
      const k = typeof item === 'string' ? item : JSON.stringify(item);
      if (!seen.has(k)) { seen.add(k); out.push(item); }
    }
  }
  return out;
};

const mergeProgressTracker = (local: any, remote: any): any => {
  if (!local) return remote;
  if (!remote) return local;
  const merged: any = { ...local };

  // Merge per-question attempt records (dedupe by mode/question/timestamp/correctness).
  const recMap = new Map<string, any>();
  for (const rec of [...(remote.questionRecords || []), ...(local.questionRecords || [])]) {
    if (!rec || typeof rec !== 'object') continue;
    const k = [rec.mode, rec.questionId, rec.timestamp, rec.isCorrect ? '1' : '0'].join('|');
    if (!recMap.has(k)) recMap.set(k, rec);
  }
  const questionRecords = Array.from(recMap.values())
    .sort((a, b) => String(a.timestamp || '').localeCompare(String(b.timestamp || '')))
    .slice(-4000);
  merged.questionRecords = questionRecords;

  const recAnswered = new Set(questionRecords.map((r: any) => r.questionId)).size;
  const recCorrect = new Set(questionRecords.filter((r: any) => r.isCorrect).map((r: any) => r.questionId)).size;
  merged.totalQuestionsAnswered = Math.max(Number(local.totalQuestionsAnswered) || 0, Number(remote.totalQuestionsAnswered) || 0, recAnswered);
  merged.totalCorrect = Math.max(Number(local.totalCorrect) || 0, Number(remote.totalCorrect) || 0, recCorrect);

  // Category accuracy: take the combined best counts per category.
  const catAcc: Record<string, { correct: number; total: number }> = {};
  for (const src of [remote.categoryAccuracy || {}, local.categoryAccuracy || {}]) {
    for (const [cat, v] of Object.entries(src as Record<string, any>)) {
      if (!v) continue;
      const cur = catAcc[cat] || { correct: 0, total: 0 };
      const total = Math.max(cur.total, Number((v as any).total) || 0);
      const correct = Math.min(total, Math.max(cur.correct, Number((v as any).correct) || 0));
      catAcc[cat] = { total, correct };
    }
  }
  merged.categoryAccuracy = catAcc;

  // Streak: keep the stronger/current record.
  const ls = local.streak || {};
  const rs = remote.streak || {};
  merged.streak = {
    current: Math.max(Number(ls.current) || 0, Number(rs.current) || 0),
    longest: Math.max(Number(ls.longest) || 0, Number(rs.longest) || 0),
    lastDate: String(ls.lastDate || '') >= String(rs.lastDate || '') ? (ls.lastDate || '') : (rs.lastDate || ''),
  };

  // Daily goals by date.
  const goals = new Map<string, any>();
  for (const g of [...(remote.dailyGoals || []), ...(local.dailyGoals || [])]) {
    if (!g || !g.date) continue;
    const cur = goals.get(g.date);
    if (!cur) { goals.set(g.date, { ...g }); continue; }
    const qa = Math.max(Number(cur.questionsAnswered) || 0, Number(g.questionsAnswered) || 0);
    const cc = Math.min(qa, Math.max(Number(cur.correctCount) || 0, Number(g.correctCount) || 0));
    goals.set(g.date, { date: g.date, questionsAnswered: qa, correctCount: cc, goalMet: Boolean(cur.goalMet || g.goalMet) });
  }
  merged.dailyGoals = Array.from(goals.values()).sort((a, b) => String(a.date).localeCompare(String(b.date)));

  // Exam history union.
  const examMap = new Map<string, any>();
  for (const e of [...(remote.examHistory || []), ...(local.examHistory || [])]) {
    if (!e) continue;
    const k = String(e.id || [e.date, e.mode, e.type, e.totalQuestions, e.correctAnswers].join('|'));
    if (!examMap.has(k)) examMap.set(k, e);
  }
  merged.examHistory = Array.from(examMap.values()).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

  // Achievements OR-unlock.
  const achMap = new Map<string, any>();
  for (const a of [...(remote.achievements || []), ...(local.achievements || [])]) {
    if (!a || !a.id) continue;
    const cur = achMap.get(a.id);
    if (!cur || (a.unlocked && !cur.unlocked)) achMap.set(a.id, { ...cur, ...a, unlocked: Boolean(a.unlocked || cur?.unlocked) });
    else if (a.unlocked && cur.unlocked && !cur.unlockedAt && a.unlockedAt) cur.unlockedAt = a.unlockedAt;
  }
  merged.achievements = Array.from(achMap.values());

  // Mistake patterns union by category.
  const patternMap = new Map<string, any>();
  for (const p of [...(remote.mistakePatterns || []), ...(local.mistakePatterns || [])]) {
    if (!p || !p.category) continue;
    const cur = patternMap.get(p.category);
    if (!cur) { patternMap.set(p.category, { ...p, questionIds: [...(p.questionIds || [])] }); continue; }
    cur.count = Math.max(Number(cur.count) || 0, Number(p.count) || 0);
    cur.questionIds = Array.from(new Set([...(cur.questionIds || []), ...(p.questionIds || [])]));
    cur.lastSeen = String(cur.lastSeen || '') >= String(p.lastSeen || '') ? cur.lastSeen : p.lastSeen;
  }
  merged.mistakePatterns = Array.from(patternMap.values());

  // Study sessions by date.
  const sessions = new Map<string, any>();
  for (const s of [...(remote.studySessions || []), ...(local.studySessions || [])]) {
    if (!s || !s.date) continue;
    const cur = sessions.get(s.date);
    if (!cur) { sessions.set(s.date, { ...s }); continue; }
    sessions.set(s.date, {
      date: s.date,
      durationMinutes: Math.max(Number(cur.durationMinutes) || 0, Number(s.durationMinutes) || 0),
      questionsAnswered: Math.max(Number(cur.questionsAnswered) || 0, Number(s.questionsAnswered) || 0),
      correctCount: Math.max(Number(cur.correctCount) || 0, Number(s.correctCount) || 0),
    });
  }
  merged.studySessions = Array.from(sessions.values()).sort((a, b) => String(a.date).localeCompare(String(b.date)));

  // Answered IDs per mode union.
  const answered: Record<string, string[]> = {};
  const modes = new Set([...Object.keys(local.answeredQuestionIds || {}), ...Object.keys(remote.answeredQuestionIds || {})]);
  for (const mode of modes) {
    answered[mode] = unionArrays(local.answeredQuestionIds?.[mode], remote.answeredQuestionIds?.[mode]) as string[];
  }
  merged.answeredQuestionIds = answered;

  merged.perfectChapterChecked = unionArrays(local.perfectChapterChecked, remote.perfectChapterChecked);
  merged.recentQuestionTimes = [...(remote.recentQuestionTimes || []), ...(local.recentQuestionTimes || [])].slice(-15);
  merged.consecutiveCorrectNoHints = Math.max(Number(local.consecutiveCorrectNoHints) || 0, Number(remote.consecutiveCorrectNoHints) || 0);
  merged.maxConsecutiveCorrectNoHints = Math.max(Number(local.maxConsecutiveCorrectNoHints) || 0, Number(remote.maxConsecutiveCorrectNoHints) || 0);
  merged.weakCategoryHistory = { ...(remote.weakCategoryHistory || {}), ...(local.weakCategoryHistory || {}) };
  delete merged._recordedQuestionIds;
  return merged;
};

const mergeKeyValue = (key: string, localRaw: string | undefined, remoteRaw: string | undefined): string | undefined => {
  if (localRaw === remoteRaw) return localRaw ?? remoteRaw;
  if (localRaw === undefined) return remoteRaw;
  if (remoteRaw === undefined) return localRaw;

  if (key === 'atpl_faa_progress' || key.endsWith('_atpl_faa_progress')) {
    return JSON.stringify(mergeProgressTracker(parseJson(localRaw), parseJson(remoteRaw)));
  }
  if (key === 'atpl_faa_bookmarks') {
    const l = parseJson(localRaw) || {};
    const r = parseJson(remoteRaw) || {};
    const merged: Record<string, any[]> = {};
    for (const mode of new Set([...Object.keys(l), ...Object.keys(r)])) {
      merged[mode] = unionArrays(l[mode], r[mode]);
    }
    return JSON.stringify(merged);
  }
  // Drill mastery map: max per question.
  if (key.startsWith('faa_') && key.endsWith('_drill_mastered')) {
    const l = parseJson(localRaw);
    const r = parseJson(remoteRaw);
    if (l && r && typeof l === 'object' && typeof r === 'object' && !Array.isArray(l) && !Array.isArray(r)) {
      const merged: Record<string, number> = {};
      for (const [id, v] of Object.entries({ ...r, ...l })) {
        const lv = Number((l as any)[id]) || 0;
        const rv = Number((r as any)[id]) || 0;
        merged[id] = Math.max(lv, rv) || (typeof v === 'number' ? v : 0);
      }
      return JSON.stringify(merged);
    }
  }
  // Drill meta: prefer latest updatedAt, union retry IDs.
  if (key.startsWith('faa_') && key.endsWith('_drill_meta')) {
    const l = parseJson(localRaw) || {};
    const r = parseJson(remoteRaw) || {};
    const latest = (Number(r.updatedAt) || 0) >= (Number(l.updatedAt) || 0) ? r : l;
    return JSON.stringify({
      ...latest,
      retryIds: Array.from(new Set([...(l.retryIds || []), ...(r.retryIds || [])])),
      updatedAt: Math.max(Number(l.updatedAt) || 0, Number(r.updatedAt) || 0),
    });
  }
  // Saved quiz session: latest startedAt wins.
  if (key.startsWith('faa_') && key.endsWith('_quiz_session')) {
    const l = parseJson(localRaw) || {};
    const r = parseJson(remoteRaw) || {};
    return (Number(r.startedAt) || 0) >= (Number(l.startedAt) || 0) ? remoteRaw : localRaw;
  }
  // Chapter answer maps (and other maps): union, remote entries win only when local missing.
  if (key.includes('_progress_')) {
    const l = parseJson(localRaw);
    const r = parseJson(remoteRaw);
    if (l && r && typeof l === 'object' && typeof r === 'object') {
      return JSON.stringify({ ...l, ...r });
    }
  }
  // Position keys: keep the furthest/later meaningful value (max integer).
  if (key.endsWith('_pos')) {
    const ln = parseInt(localRaw, 10); const rn = parseInt(remoteRaw, 10);
    if (Number.isFinite(ln) || Number.isFinite(rn)) return String(Math.max(Number.isFinite(ln) ? ln : 0, Number.isFinite(rn) ? rn : 0));
  }
  return remoteRaw;
};

export function mergeFaaSnapshots(local: Record<string, string>, remote: Record<string, string>): Record<string, string> {
  const merged: Record<string, string> = {};
  const keys = new Set([...Object.keys(local), ...Object.keys(remote)]);
  for (const key of keys) {
    const val = mergeKeyValue(key, local[key], remote[key]);
    if (val !== undefined) merged[key] = val;
  }
  return merged;
}

export function applyFaaSnapshotToLocal(snapshot: Record<string, string>): boolean {
  let changed = false;
  try {
    for (const [key, value] of Object.entries(snapshot)) {
      if (localStorage.getItem(key) !== value) {
        localStorage.setItem(key, value);
        changed = true;
      }
    }
  } catch { /* ignore quota */ }
  return changed;
}

let pushTimer: ReturnType<typeof setTimeout> | null = null;
let syncing = false;

export function scheduleFaaCloudSync(delayMs: number = 900): void {
  if (!cloudSyncAvailable()) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    flushFaaCloudSync().catch(() => {});
  }, delayMs);
}

export async function flushFaaCloudSync(): Promise<boolean> {
  if (!cloudSyncAvailable()) return false;
  if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; }
  if (syncing) return false;
  syncing = true;
  try {
    const snapshot = collectFaaProgressSnapshot();
    return await saveCloudFaaProgress(snapshot, Date.now());
  } finally {
    syncing = false;
  }
}

/**
 * Pull the cloud snapshot, merge with local progress (union of progress from all devices),
 * write the merged state locally and push it back as the canonical snapshot.
 */
export async function pullAndMergeFaaCloudProgress(): Promise<boolean> {
  if (!cloudSyncAvailable()) return false;
  if (syncing) return false;
  syncing = true;
  try {
    const remote = await loadCloudFaaProgress();
    const local = collectFaaProgressSnapshot();
    if (!remote) {
      if (Object.keys(local).length > 0) await saveCloudFaaProgress(local, Date.now());
      return false;
    }
    const merged = mergeFaaSnapshots(local, remote.data);
    const changed = applyFaaSnapshotToLocal(merged);
    await saveCloudFaaProgress(merged, Date.now());
    if (changed) {
      try { window.dispatchEvent(new CustomEvent('faa-cloud-sync-applied')); } catch { /* ignore */ }
    }
    return changed;
  } catch (err) {
    console.warn('FAA cloud sync failed:', err);
    return false;
  } finally {
    syncing = false;
  }
}

let listenersInstalled = false;
const onVisibility = () => {
  if (document.visibilityState === 'visible') {
    pullAndMergeFaaCloudProgress().catch(() => {});
  } else {
    flushFaaCloudSync().catch(() => {});
  }
};
const onOnline = () => { pullAndMergeFaaCloudProgress().catch(() => {}); };
const onPageHide = () => { flushFaaCloudSync().catch(() => {}); };

export function startFaaCloudSync(): () => void {
  if (!cloudSyncAvailable()) return () => {};
  if (!listenersInstalled) {
    listenersInstalled = true;
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    window.addEventListener('pagehide', onPageHide);
  }
  pullAndMergeFaaCloudProgress().catch(() => {});
  return () => {
    flushFaaCloudSync().catch(() => {});
    if (listenersInstalled) {
      listenersInstalled = false;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pagehide', onPageHide);
    }
  };
}
