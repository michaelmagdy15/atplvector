import { FAAQuestion, FAATestMode } from '../types';

const questionsCache: Partial<Record<FAATestMode, FAAQuestion[]>> = {};

export const parseFigureNumbers = (text: unknown): number[] => {
    if (typeof text !== 'string') return [];
    const refs = new Set<number>();
    const re = /[Ff]igures?\.?\s*(\d{1,3}[A-Za-z]?(?:\s*(?:,|&|\band\b|\bto\b)\s*\d{1,3}[A-Za-z]?)*)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
        const numbers = m[1].match(/\d{1,3}/g) || [];
        for (const n of numbers) refs.add(parseInt(n, 10));
    }
    return Array.from(refs).filter(n => n > 0);
};

export const isValidFAAQuestion = (q: any): boolean => {
    if (!q || typeof q.id !== 'string' || !q.id.trim()) return false;
    if (typeof q.text !== 'string' || !q.text.trim()) return false;
    if (!q.options || typeof q.options !== 'object') return false;
    if (!['A', 'B', 'C', 'D'].includes(q.correct)) return false;
    const answer = q.options[q.correct];
    if (typeof answer !== 'string' || !answer.trim()) return false;
    const options = Object.values(q.options).filter(v => typeof v === 'string' && v.trim());
    if (options.length < 3) return false;
    const distinct = new Set(options.map(v => String(v).trim().toLowerCase()));
    return distinct.size === options.length;
};

export const getFAAQuestions = async (mode: FAATestMode): Promise<FAAQuestion[]> => {
    if (questionsCache[mode]) {
        return questionsCache[mode]!;
    }

    try {
        const response = await fetch(`/question-bank/faa/${mode}_questions.json`);
        if (!response.ok) {
            throw new Error(`Failed to load FAA questions for ${mode}`);
        }
        const raw: any[] = await response.json();
        const mapped: FAAQuestion[] = [];
        for (const q of raw) {
            if (!isValidFAAQuestion(q)) {
                console.warn('Skipping invalid FAA question', mode, q?.id);
                continue;
            }
            const rawRefs = Array.isArray(q.figureRefs)
                ? q.figureRefs.filter((n: any) => typeof n === 'number' && n > 0)
                : [];
            const textRefs = parseFigureNumbers(q.text);
            let figureRef: number | undefined = typeof q.figureRef === 'number' ? q.figureRef : undefined;
            let figureRefs = Array.from(new Set([...(figureRef ? [figureRef] : []), ...rawRefs, ...textRefs]));
            if (!figureRef && figureRefs.length > 0) figureRef = figureRefs[0];
            if (figureRef && figureRefs.length === 0) figureRefs = [figureRef];
            mapped.push({
                id: q.id.startsWith(mode) ? q.id : `${mode}-${q.id}`,
                plt: q.plt || '',
                text: q.text,
                options: q.options,
                correct: q.correct,
                explanation: q.explanation,
                category: q.category,
                figureRef,
                figureRefs: figureRefs.length > 1 ? figureRefs : (rawRefs.length > 0 ? figureRefs : undefined),
            });
        }
        questionsCache[mode] = mapped;
        return mapped;
    } catch (err) {
        console.error("Error fetching FAA questions:", err);
        return [];
    }
};

export const getCachedFAAQuestions = (mode: FAATestMode): FAAQuestion[] => {
    return questionsCache[mode] || [];
};
