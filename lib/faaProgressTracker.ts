/**
 * FAA Progress tracking: streaks, daily goals, achievements, mistake patterns, exam history.
 * All data persisted to localStorage with instant local updates.
 */

import { scheduleFaaCloudSync } from './faaCloudSync';

export interface DailyGoal {
  date: string;       // "2026-08-08" (local date)
  questionsAnswered: number;
  correctCount: number;
  goalMet: boolean;
}

export interface Streak {
  current: number;
  longest: number;
  lastDate: string;
}

export interface Achievement {
  id: string;
  name: string;
  description: string;
  icon: string;
  unlocked: boolean;
  unlockedAt?: string;
}

export interface MistakePattern {
  category: string;
  count: number;
  questionIds: string[];
  lastSeen: string;
}

export interface StudySession {
  date: string;
  durationMinutes: number;
  questionsAnswered: number;
  correctCount: number;
}

export interface ExamRecord {
  id: string;
  mode: string;
  type: 'quiz' | 'exam';
  date: string;
  totalQuestions: number;
  correctAnswers: number;
  timeSpentSeconds: number;
  passed: boolean;
  category?: string;
}

export interface QuestionRecord {
  questionId: string;
  mode: string;
  isCorrect: boolean;
  timeSeconds: number;
  timestamp: string;
  category?: string;
  usedReasoningChain?: boolean;
}

export interface ProgressData {
  streak: Streak;
  dailyGoals: DailyGoal[];
  achievements: Achievement[];
  mistakePatterns: MistakePattern[];
  studySessions: StudySession[];
  totalQuestionsAnswered: number;
  totalCorrect: number;
  categoryAccuracy: Record<string, { correct: number; total: number }>;
  recentQuestionTimes: number[];
  consecutiveCorrectNoHints: number;
  maxConsecutiveCorrectNoHints: number;
  perfectChapterChecked: string[];
  weakCategoryHistory: Record<string, number>;
  examHistory: ExamRecord[];
  questionRecords: QuestionRecord[];
  answeredQuestionIds: Record<string, string[]>;
}

const DAILY_GOAL_TARGET = 15;
const LEGACY_STORAGE_KEY = 'atpl_faa_progress';
let _userId: string | null = null;

export function setProgressUserId(userId: string | null): void {
  _userId = userId;
}

export function getProgressUserId(): string | null {
  return _userId;
}

function getStorageKey(): string {
  return _userId ? `${_userId}_atpl_faa_progress` : LEGACY_STORAGE_KEY;
}

function getDefaultAchievements(): Achievement[] {
  return [
    { id: "first-10", name: "Getting Started", description: "Answer your first 10 questions", icon: "1", unlocked: false },
    { id: "first-50", name: "On a Roll", description: "Answer 50 questions total", icon: "50", unlocked: false },
    { id: "first-100", name: "Century Club", description: "Answer 100 questions total", icon: "100", unlocked: false },
    { id: "first-500", name: "Halfway There", description: "Answer 500 questions total", icon: "500", unlocked: false },
    { id: "streak-3", name: "Hat Trick", description: "3-day study streak", icon: "3d", unlocked: false },
    { id: "streak-7", name: "Week Warrior", description: "7-day study streak", icon: "7d", unlocked: false },
    { id: "streak-14", name: "Dedicated Pilot", description: "14-day study streak", icon: "14d", unlocked: false },
    { id: "streak-30", name: "Flight Commander", description: "30-day study streak", icon: "30d", unlocked: false },
    { id: "perfect-chapter", name: "Perfect Score", description: "100% on a chapter quiz", icon: "A+", unlocked: false },
    { id: "speed-demon", name: "Speed Demon", description: "Answer 10 questions in under 2 minutes", icon: "⚡", unlocked: false },
    { id: "no-hints", name: "No Hints Needed", description: "Answer 20 questions in a row without using hints", icon: "🧠", unlocked: false },
    { id: "weak-conqueror", name: "Weak Conqueror", description: "Improve accuracy in a weak category by 20%", icon: "📈", unlocked: false },
    { id: "all-categories", name: "Well Rounded", description: "Study all 12 PPL categories", icon: "🎯", unlocked: false },
    { id: "night-owl", name: "Night Owl", description: "Study between midnight and 5 AM", icon: "🦉", unlocked: false },
    { id: "early-bird", name: "Early Bird", description: "Study before 6 AM", icon: "🐦", unlocked: false },
  ];
}

function getDefaultProgress(): ProgressData {
  return {
    streak: { current: 0, longest: 0, lastDate: "" },
    dailyGoals: [],
    achievements: getDefaultAchievements(),
    mistakePatterns: [],
    studySessions: [],
    totalQuestionsAnswered: 0,
    totalCorrect: 0,
    categoryAccuracy: {},
    recentQuestionTimes: [],
    consecutiveCorrectNoHints: 0,
    maxConsecutiveCorrectNoHints: 0,
    perfectChapterChecked: [],
    weakCategoryHistory: {},
    examHistory: [],
    questionRecords: [],
    answeredQuestionIds: {},
  };
}

function normalizeProgress(data: any): ProgressData {
  if (!data.achievements) data.achievements = getDefaultAchievements();
  if (!Array.isArray(data.dailyGoals)) data.dailyGoals = [];
  if (!data.streak) data.streak = { current: 0, longest: 0, lastDate: "" };
  if (!data.mistakePatterns) data.mistakePatterns = [];
  if (!data.studySessions) data.studySessions = [];
  if (!data.categoryAccuracy) data.categoryAccuracy = {};
  if (!data.recentQuestionTimes) data.recentQuestionTimes = [];
  if (data.consecutiveCorrectNoHints === undefined) data.consecutiveCorrectNoHints = 0;
  if (data.maxConsecutiveCorrectNoHints === undefined) data.maxConsecutiveCorrectNoHints = 0;
  if (!data.perfectChapterChecked) data.perfectChapterChecked = [];
  if (!data.weakCategoryHistory) data.weakCategoryHistory = {};
  if (!data.examHistory) data.examHistory = [];
  if (!data.questionRecords) data.questionRecords = [];
  if (!data.answeredQuestionIds) data.answeredQuestionIds = {};
  if (typeof data.totalQuestionsAnswered !== 'number') data.totalQuestionsAnswered = 0;
  if (typeof data.totalCorrect !== 'number') data.totalCorrect = 0;
  delete data._recordedQuestionIds;
  return data as ProgressData;
}

function loadProgress(): ProgressData {
  try {
    const key = getStorageKey();
    let raw = localStorage.getItem(key);
    // Migrate legacy global progress to the signed-in user's key once.
    if (!raw && _userId) {
      const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacy) {
        localStorage.setItem(key, legacy);
        raw = legacy;
      }
    }
    if (raw) {
      return normalizeProgress(JSON.parse(raw));
    }
  } catch { /* ignore */ }
  return getDefaultProgress();
}

function saveProgress(data: ProgressData): void {
  try {
    localStorage.setItem(getStorageKey(), JSON.stringify(data));
    scheduleFaaCloudSync();
  } catch { /* ignore */ }
}

export function localDateStr(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function yesterdayLocalStr(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return localDateStr(d);
}

export function getProgress(): ProgressData {
  return loadProgress();
}

function unlockAchievement(data: ProgressData, id: string): void {
  const a = data.achievements.find(x => x.id === id);
  if (a && !a.unlocked) {
    a.unlocked = true;
    a.unlockedAt = new Date().toISOString();
  }
}

function applyAnswerToStats(
  data: ProgressData,
  category: string | undefined,
  isCorrect: boolean,
  timeSeconds: number,
  usedReasoningChain: boolean = false
): void {
  const today = localDateStr();
  const cat = category || "General";

  data.totalQuestionsAnswered++;
  if (isCorrect) data.totalCorrect++;

  if (!data.categoryAccuracy[cat]) {
    data.categoryAccuracy[cat] = { correct: 0, total: 0 };
  }
  data.categoryAccuracy[cat].total++;
  if (isCorrect) data.categoryAccuracy[cat].correct++;

  // Update streak using local calendar dates.
  if (data.streak.lastDate !== today) {
    if (data.streak.lastDate === yesterdayLocalStr()) {
      data.streak.current++;
    } else {
      data.streak.current = 1;
    }
    data.streak.lastDate = today;
    if (data.streak.current > data.streak.longest) {
      data.streak.longest = data.streak.current;
    }
  }

  // Update daily goal.
  let dailyGoal = data.dailyGoals.find(g => g.date === today);
  if (!dailyGoal) {
    dailyGoal = { date: today, questionsAnswered: 0, correctCount: 0, goalMet: false };
    data.dailyGoals.push(dailyGoal);
  }
  dailyGoal.questionsAnswered++;
  if (isCorrect) dailyGoal.correctCount++;
  if (dailyGoal.questionsAnswered >= DAILY_GOAL_TARGET && !dailyGoal.goalMet) {
    dailyGoal.goalMet = true;
  }

  data.recentQuestionTimes.push(timeSeconds);
  if (data.recentQuestionTimes.length > 15) {
    data.recentQuestionTimes = data.recentQuestionTimes.slice(-15);
  }

  if (isCorrect && !usedReasoningChain) {
    data.consecutiveCorrectNoHints++;
    if (data.consecutiveCorrectNoHints > data.maxConsecutiveCorrectNoHints) {
      data.maxConsecutiveCorrectNoHints = data.consecutiveCorrectNoHints;
    }
  } else {
    data.consecutiveCorrectNoHints = 0;
  }

  // Track accuracy improvement against the previous baseline (checked before overwriting).
  const acc = data.categoryAccuracy[cat];
  const prevAcc = data.weakCategoryHistory[cat];
  const currentAcc = acc.total > 0 ? acc.correct / acc.total : 1;
  if (prevAcc === undefined) {
    data.weakCategoryHistory[cat] = currentAcc;
  } else if (acc.total >= 5 && currentAcc - prevAcc >= 0.2) {
    unlockAchievement(data, 'weak-conqueror');
    data.weakCategoryHistory[cat] = currentAcc;
  }

  if (!isCorrect) {
    const existing = data.mistakePatterns.find(p => p.category === cat);
    if (existing) {
      existing.count++;
      existing.lastSeen = today;
    } else {
      data.mistakePatterns.push({ category: cat, count: 1, questionIds: [], lastSeen: today });
    }
  }

  let session = data.studySessions.find(s => s.date === today);
  if (!session) {
    session = { date: today, durationMinutes: 0, questionsAnswered: 0, correctCount: 0 };
    data.studySessions.push(session);
  }
  session.questionsAnswered++;
  if (isCorrect) session.correctCount++;
  session.durationMinutes = Math.max(session.durationMinutes, Math.ceil(timeSeconds / 60));

  checkAchievements(data);
}

export function recordAnswer(
  questionId: string,
  category: string | undefined,
  isCorrect: boolean,
  timeSeconds: number,
  usedReasoningChain: boolean = false
): ProgressData {
  const data = loadProgress();
  applyAnswerToStats(data, category, isCorrect, timeSeconds, usedReasoningChain);
  if (!isCorrect) {
    const cat = category || 'General';
    const pattern = data.mistakePatterns.find(p => p.category === cat);
    if (pattern && !pattern.questionIds.includes(questionId)) pattern.questionIds.push(questionId);
  }
  saveProgress(data);
  return data;
}

function checkAchievements(data: ProgressData): void {
  const now = new Date().toISOString();
  const hour = new Date().getHours();

  if (data.totalQuestionsAnswered >= 10) unlockAchievement(data, "first-10");
  if (data.totalQuestionsAnswered >= 50) unlockAchievement(data, "first-50");
  if (data.totalQuestionsAnswered >= 100) unlockAchievement(data, "first-100");
  if (data.totalQuestionsAnswered >= 500) unlockAchievement(data, "first-500");
  if (data.streak.current >= 3) unlockAchievement(data, "streak-3");
  if (data.streak.current >= 7) unlockAchievement(data, "streak-7");
  if (data.streak.current >= 14) unlockAchievement(data, "streak-14");
  if (data.streak.current >= 30) unlockAchievement(data, "streak-30");

  if (data.recentQuestionTimes.length >= 10) {
    const last10 = data.recentQuestionTimes.slice(-10);
    const totalTime = last10.reduce((sum, t) => sum + t, 0);
    if (totalTime < 120) unlockAchievement(data, "speed-demon");
  }

  if (data.maxConsecutiveCorrectNoHints >= 20) unlockAchievement(data, "no-hints");
  if (hour >= 0 && hour < 5) unlockAchievement(data, "night-owl");
  if (hour >= 4 && hour < 6) unlockAchievement(data, "early-bird");

  const catsStudied = new Set(Object.keys(data.categoryAccuracy));
  if (catsStudied.size >= 12) unlockAchievement(data, "all-categories");

  // Ensure unlocked achievements carry a timestamp.
  for (const a of data.achievements) {
    if (a.unlocked && !a.unlockedAt) a.unlockedAt = now;
  }
}

export function getTodayGoal(): { answered: number; target: number; met: boolean; correct: number } {
  const data = loadProgress();
  const today = localDateStr();
  const goal = data.dailyGoals.find(g => g.date === today);
  return {
    answered: goal?.questionsAnswered || 0,
    target: DAILY_GOAL_TARGET,
    met: goal?.goalMet || false,
    correct: goal?.correctCount || 0,
  };
}

export function getWeakCategories(threshold: number = 0.6): { category: string; accuracy: number; attempts: number }[] {
  const data = loadProgress();
  return Object.entries(data.categoryAccuracy)
    .map(([cat, { correct, total }]) => ({
      category: cat,
      accuracy: total > 0 ? correct / total : 1,
      attempts: total,
    }))
    .filter(c => c.attempts >= 3 && c.accuracy < threshold)
    .sort((a, b) => a.accuracy - b.accuracy);
}

export function getOverallAccuracy(): number {
  const data = loadProgress();
  return data.totalQuestionsAnswered > 0
    ? data.totalCorrect / data.totalQuestionsAnswered
    : 0;
}

export function getStudyStreak(): number {
  return loadProgress().streak.current;
}

export function recordChapterComplete(
  chapterId: string,
  totalQuestions: number,
  correctAnswers: number
): void {
  if (totalQuestions <= 0 || correctAnswers < totalQuestions) return;
  const data = loadProgress();
  if (data.perfectChapterChecked.includes(chapterId)) return;
  data.perfectChapterChecked.push(chapterId);
  unlockAchievement(data, 'perfect-chapter');
  saveProgress(data);
}

export function resetProgress(): void {
  saveProgress(getDefaultProgress());
}

export function recordExam(record: Omit<ExamRecord, 'id'>): void {
  const data = loadProgress();
  const id = `exam-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  data.examHistory.push({ ...record, id });
  saveProgress(data);
}

export function recordQuestionAnswer(record: QuestionRecord): void {
  const data = loadProgress();
  data.questionRecords.push(record);
  if (data.questionRecords.length > 5000) {
    data.questionRecords = data.questionRecords.slice(-4000);
  }
  if (!data.answeredQuestionIds[record.mode]) {
    data.answeredQuestionIds[record.mode] = [];
  }
  if (record.isCorrect && !data.answeredQuestionIds[record.mode].includes(record.questionId)) {
    data.answeredQuestionIds[record.mode].push(record.questionId);
  }
  applyAnswerToStats(data, record.category, record.isCorrect, record.timeSeconds, record.usedReasoningChain || false);
  if (!record.isCorrect) {
    const cat = record.category || 'General';
    const pattern = data.mistakePatterns.find(p => p.category === cat);
    if (pattern && !pattern.questionIds.includes(record.questionId)) pattern.questionIds.push(record.questionId);
  }
  saveProgress(data);
}

export function getLatestQuestionResults(mode: string): Record<string, boolean> {
  const data = loadProgress();
  const latest: Record<string, boolean> = {};
  for (const record of data.questionRecords) {
    if (record.mode === mode) latest[record.questionId] = record.isCorrect;
  }
  return latest;
}

export function getExamHistory(): ExamRecord[] {
  return loadProgress().examHistory;
}

export function getAnsweredIds(mode: string): string[] {
  const data = loadProgress();
  const ids = new Set<string>();
  for (const record of data.questionRecords) {
    if (record.mode === mode) ids.add(record.questionId);
  }
  if (ids.size === 0) return data.answeredQuestionIds[mode] || [];
  return Array.from(ids);
}

export function getAnsweredCount(mode: string): number {
  return getAnsweredIds(mode).length;
}

export function clearQuestionAnswers(mode: string, questionIds: string[]): void {
  const data = loadProgress();
  const idSet = new Set(questionIds);
  data.questionRecords = data.questionRecords.filter(r => !(r.mode === mode && idSet.has(r.questionId)));
  if (data.answeredQuestionIds[mode]) {
    data.answeredQuestionIds[mode] = data.answeredQuestionIds[mode].filter(id => !idSet.has(id));
  }
  saveProgress(data);
}

export function resetModeProgress(mode: string): void {
  const data = loadProgress();
  data.questionRecords = data.questionRecords.filter(r => r.mode !== mode);
  delete data.answeredQuestionIds[mode];
  saveProgress(data);
}

export function getCategoryStats(): { category: string; correct: number; total: number; accuracy: number }[] {
  const data = loadProgress();
  return Object.entries(data.categoryAccuracy)
    .map(([cat, { correct, total }]) => ({
      category: cat,
      correct,
      total,
      accuracy: total > 0 ? correct / total : 0,
    }))
    .filter(c => c.total > 0)
    .sort((a, b) => a.accuracy - b.accuracy);
}
