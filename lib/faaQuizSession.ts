import { scheduleFaaCloudSync } from './faaCloudSync';

export interface FAAQuizSession {
    questionIds: string[];
    answers: Record<string, string>;
    currentIndex: number;
    startedAt: number;
    category: string;
}

const keyFor = (mode: string) => `faa_${mode}_quiz_session`;

export function getQuizSession(mode: string): FAAQuizSession | null {
    try {
        const raw = localStorage.getItem(keyFor(mode));
        if (!raw) return null;
        const data = JSON.parse(raw);
        if (!data || !Array.isArray(data.questionIds) || data.questionIds.length === 0) return null;
        return {
            questionIds: data.questionIds,
            answers: data.answers && typeof data.answers === 'object' ? data.answers : {},
            currentIndex: Number.isFinite(data.currentIndex) ? data.currentIndex : 0,
            startedAt: Number.isFinite(data.startedAt) ? data.startedAt : Date.now(),
            category: typeof data.category === 'string' ? data.category : 'Custom Test',
        };
    } catch {
        return null;
    }
}

export function saveQuizSession(mode: string, session: FAAQuizSession): void {
    try {
        localStorage.setItem(keyFor(mode), JSON.stringify(session));
        scheduleFaaCloudSync();
    } catch { /* ignore quota */ }
}

export function clearQuizSession(mode: string): void {
    try {
        localStorage.removeItem(keyFor(mode));
        scheduleFaaCloudSync();
    } catch { /* ignore */ }
}
