import React, { useState, useMemo } from 'react';
import { Shuffle, X, Hash, BookOpen, Filter, Bookmark, Eye, AlertCircle } from 'lucide-react';
import { FAAQuestion as Question } from '../../types';
import { sfx } from '../../utils/sfx';
import { getBookmarks } from '../../lib/faaBookmarks';
import { getLatestQuestionResults } from '../../lib/faaProgressTracker';

interface QuizSetupProps {
    questions: Question[];
    mode: string;
    chapters?: { id: string; title: string; total: number }[];
    onStart: (selectedQuestions: Question[], category: string) => void;
    onClose: () => void;
}

const QUESTION_COUNTS: (number | 'all')[] = [10, 20, 30, 50, 'all'];

const getChapterFromId = (id: string): string => {
    const parts = id.split('-');
    return parts.length >= 2 ? parts[1] : parts[0];
};

function shuffle<T>(arr: T[]): T[] {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

export const QuizSetup: React.FC<QuizSetupProps> = ({ questions, mode, chapters, onStart, onClose }) => {
    const allChapters = useMemo(() => {
        if (chapters && chapters.length > 0) return chapters;
        const map = new Map<string, number>();
        questions.forEach(q => {
            const id = getChapterFromId(q.id);
            map.set(id, (map.get(id) || 0) + 1);
        });
        return Array.from(map.entries())
            .map(([id, total]) => ({ id, title: `Chapter ${id}`, total }))
            .sort((a, b) => parseInt(a.id, 10) - parseInt(b.id, 10));
    }, [chapters, questions]);

    const [selectedChapters, setSelectedChapters] = useState<Set<string>>(() => new Set(allChapters.map(c => c.id)));
    const [selectedCount, setSelectedCount] = useState<number | 'all'>(20);
    const [filters, setFilters] = useState({ unseen: false, incorrect: false, bookmarked: false });

    const bookmarks = useMemo(() => new Set(getBookmarks(mode)), [mode]);
    const latest = useMemo(() => getLatestQuestionResults(mode), [mode]);

    const filteredQuestions = useMemo(() => {
        return questions.filter(q => {
            if (!selectedChapters.has(getChapterFromId(q.id))) return false;
            if (filters.unseen && latest[q.id] !== undefined) return false;
            if (filters.incorrect && latest[q.id] !== false) return false;
            if (filters.bookmarked && !bookmarks.has(q.id)) return false;
            return true;
        });
    }, [questions, selectedChapters, filters, latest, bookmarks]);

    const toggleChapter = (id: string) => {
        setSelectedChapters(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id); else next.add(id);
            return next;
        });
        sfx.playHover();
    };

    const maxCount = selectedCount === 'all' ? filteredQuestions.length : Math.min(selectedCount, filteredQuestions.length);
    const hasActiveFilter = filters.unseen || filters.incorrect || filters.bookmarked;

    const handleStart = () => {
        const picked = shuffle(filteredQuestions).slice(0, maxCount);
        if (picked.length === 0) return;
        sfx.playSelect();
        const label = selectedChapters.size === allChapters.length
            ? 'All Chapters'
            : `${selectedChapters.size} chapter${selectedChapters.size === 1 ? '' : 's'}`;
        onStart(picked, label);
    };

    const filterChips: { key: keyof typeof filters; label: string; icon: React.ReactNode }[] = [
        { key: 'unseen', label: 'Unseen only', icon: <Eye size={13} /> },
        { key: 'incorrect', label: 'Incorrect only', icon: <AlertCircle size={13} /> },
        { key: 'bookmarked', label: 'Bookmarked', icon: <Bookmark size={13} /> },
    ];

    return (
        <div style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0,0,0,0.7)', zIndex: 1000,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            animation: 'fadeIn 0.2s ease', padding: '1rem',
        }} onClick={onClose}>
            <div
                className="glass-card"
                style={{ width: '100%', maxWidth: '620px', maxHeight: '88vh', overflowY: 'auto', padding: '1.5rem' }}
                onClick={e => e.stopPropagation()}
            >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.1rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <Shuffle size={18} color="#38bdf8" />
                        <h3 style={{ margin: 0 }}>Custom Test</h3>
                    </div>
                    <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                        <X size={18} />
                    </button>
                </div>

                {/* Chapters */}
                <div style={{ marginBottom: '1.1rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                        <label style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                            <BookOpen size={14} style={{ verticalAlign: 'middle', marginRight: '4px' }} />
                            Chapters
                        </label>
                        <div style={{ display: 'flex', gap: '0.4rem' }}>
                            <button className="btn-secondary" style={{ padding: '0.2rem 0.5rem', fontSize: '0.72rem' }}
                                onClick={() => setSelectedChapters(new Set(allChapters.map(c => c.id)))}>All</button>
                            <button className="btn-secondary" style={{ padding: '0.2rem 0.5rem', fontSize: '0.72rem' }}
                                onClick={() => setSelectedChapters(new Set())}>Clear</button>
                        </div>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                        {allChapters.map(ch => {
                            const active = selectedChapters.has(ch.id);
                            return (
                                <button
                                    key={ch.id}
                                    onClick={() => toggleChapter(ch.id)}
                                    style={{
                                        padding: '0.4rem 0.7rem', borderRadius: '8px', fontSize: '0.78rem', fontWeight: 500,
                                        border: `1px solid ${active ? '#38bdf8' : 'var(--glass-border)'}`,
                                        background: active ? 'rgba(56, 189, 248, 0.15)' : 'transparent',
                                        color: active ? '#38bdf8' : 'var(--text-secondary)',
                                        cursor: 'pointer', transition: 'all 0.15s ease', fontFamily: 'inherit',
                                    }}
                                >
                                    {ch.title} ({ch.total})
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Filters */}
                <div style={{ marginBottom: '1.1rem' }}>
                    <label style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '0.5rem' }}>
                        <Filter size={14} style={{ verticalAlign: 'middle', marginRight: '4px' }} />
                        Filters
                    </label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                        {filterChips.map(f => {
                            const active = filters[f.key];
                            return (
                                <button
                                    key={f.key}
                                    onClick={() => setFilters(prev => ({ ...prev, [f.key]: !prev[f.key] }))}
                                    style={{
                                        display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
                                        padding: '0.35rem 0.65rem', borderRadius: '8px', fontSize: '0.76rem', fontWeight: 500,
                                        border: `1px solid ${active ? '#f59e0b' : 'var(--glass-border)'}`,
                                        background: active ? 'rgba(245, 158, 11, 0.15)' : 'transparent',
                                        color: active ? '#fbbf24' : 'var(--text-secondary)',
                                        cursor: 'pointer', fontFamily: 'inherit',
                                    }}
                                >
                                    {f.icon}{f.label}
                                </button>
                            );
                        })}
                        {hasActiveFilter && (
                            <button className="btn-secondary" style={{ padding: '0.35rem 0.65rem', fontSize: '0.72rem' }}
                                onClick={() => setFilters({ unseen: false, incorrect: false, bookmarked: false })}>Reset filters</button>
                        )}
                    </div>
                </div>

                {/* Question Count */}
                <div style={{ marginBottom: '1.25rem' }}>
                    <label style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)', display: 'block', marginBottom: '0.5rem' }}>
                        <Hash size={14} style={{ verticalAlign: 'middle', marginRight: '4px' }} />
                        Number of Questions
                    </label>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                        {QUESTION_COUNTS.map(count => (
                            <button
                                key={String(count)}
                                onClick={() => { setSelectedCount(count); sfx.playHover(); }}
                                style={{
                                    flex: 1, padding: '0.6rem', borderRadius: '8px', fontSize: '0.88rem', fontWeight: 600,
                                    border: `1px solid ${selectedCount === count ? '#38bdf8' : 'var(--glass-border)'}`,
                                    background: selectedCount === count ? 'rgba(56, 189, 248, 0.15)' : 'transparent',
                                    color: selectedCount === count ? '#38bdf8' : 'var(--text-secondary)',
                                    cursor: 'pointer', transition: 'all 0.15s ease', fontFamily: 'inherit',
                                }}
                            >
                                {count === 'all' ? 'All' : count}
                            </button>
                        ))}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.4rem' }}>
                        {filteredQuestions.length} questions available · starting with {maxCount}
                    </div>
                </div>

                <button
                    className="btn-primary"
                    onClick={handleStart}
                    disabled={filteredQuestions.length === 0}
                    style={{
                        width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem',
                        opacity: filteredQuestions.length === 0 ? 0.5 : 1,
                    }}
                >
                    <Shuffle size={16} />
                    Start Custom Test ({maxCount} questions)
                </button>
            </div>
        </div>
    );
};
