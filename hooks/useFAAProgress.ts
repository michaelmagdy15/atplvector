import { useState, useEffect, useCallback } from 'react';
import { FAAQuestion as Question } from '../types';
import { clearQuestionAnswers, getLatestQuestionResults, resetModeProgress } from '../lib/faaProgressTracker';
import { scheduleFaaCloudSync } from '../lib/faaCloudSync';

const getChapterFromId = (id: string): string => {
    const parts = id.split('-');
    return parts.length >= 2 ? parts[1] : parts[0];
};

export const useFAAProgress = (
    progressPrefix: string,
    questionsData: Question[],
    selectedChapter: string | null,
    reviewMode: boolean,
    mode?: string
) => {
    const [chapterProgress, setChapterProgress] = useState<Record<string, number>>({});
    const [reviewQuestions, setReviewQuestions] = useState<Question[]>([]);

    const loadProgress = useCallback(() => {
        const localAnswers: Record<string, string> = {};
        const localAnsweredByChapter: Record<string, Set<string>> = {};

        try {
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (key && key.startsWith(`${progressPrefix}_`) && key !== `${progressPrefix}_REVIEW` && !key.endsWith('_pos')) {
                    try {
                        const data = JSON.parse(localStorage.getItem(key) || '{}');
                        Object.assign(localAnswers, data);
                        const chapId = key.replace(`${progressPrefix}_`, '');
                        localAnsweredByChapter[chapId] = new Set(Object.keys(data));
                    } catch (e) {
                        console.error('Failed to parse progress for', key, e);
                    }
                }
            }
        } catch { /* ignore */ }

        const latest = mode ? getLatestQuestionResults(mode) : {};
        const newChapterProgress: Record<string, number> = {};

        for (const q of questionsData) {
            const chapId = getChapterFromId(q.id);
            const answeredLocally = localAnsweredByChapter[chapId]?.has(q.id);
            const answeredInTracker = latest[q.id] !== undefined;
            if (answeredLocally || answeredInTracker) {
                newChapterProgress[chapId] = (newChapterProgress[chapId] || 0) + 1;
            }
        }

        setChapterProgress(newChapterProgress);

        const incorrect = questionsData.filter((q: Question) => {
            if (latest[q.id] !== undefined) return latest[q.id] === false;
            const ans = localAnswers[q.id];
            return ans !== undefined && ans !== q.correct;
        });
        setReviewQuestions(incorrect);
    }, [progressPrefix, questionsData, mode]);

    useEffect(() => {
        loadProgress();
    }, [loadProgress]);

    useEffect(() => {
        if (!selectedChapter && !reviewMode) {
            loadProgress();
        }
    }, [selectedChapter, reviewMode, loadProgress]);

    const resetChapterProgress = useCallback((chapterId: string) => {
        const key = `${progressPrefix}_${chapterId}`;
        const posKey = `${key}_pos`;
        localStorage.removeItem(key);
        localStorage.removeItem(posKey);
        if (mode) {
            const ids = questionsData.filter(q => getChapterFromId(q.id) === chapterId).map(q => q.id);
            if (ids.length > 0) clearQuestionAnswers(mode, ids);
        }
        loadProgress();
    }, [progressPrefix, loadProgress, mode, questionsData]);

    const resetAllProgress = useCallback(() => {
        const keysToRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && key.startsWith(`${progressPrefix}_`)) {
                keysToRemove.push(key);
            }
        }
        for (const key of keysToRemove) {
            localStorage.removeItem(key);
        }
        if (mode) resetModeProgress(mode);
        scheduleFaaCloudSync();
        loadProgress();
    }, [progressPrefix, loadProgress, mode]);

    return { chapterProgress, reviewQuestions, resetChapterProgress, resetAllProgress, loadProgress };
};
