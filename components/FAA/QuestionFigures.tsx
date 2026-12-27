import React, { useState } from 'react';
import { FAAQuestion as Question } from '../../types';
import { getFAAFigureUrls } from '../../src/assets/figures/index';
import { FigureModal } from './FigureModal';
import { sfx } from '../../utils/sfx';

interface QuestionFiguresProps {
    mode: string | undefined;
    question: Pick<Question, 'figureRef' | 'figureRefs'>;
    compact?: boolean;
    forceModal?: boolean;
}

export const QuestionFigures: React.FC<QuestionFiguresProps> = ({ mode, question, compact = false, forceModal = false }) => {
    const [selected, setSelected] = useState<{ url: string; number: number } | null>(null);
    const figures = getFAAFigureUrls(mode, question.figureRef, question.figureRefs);
    if (figures.length === 0) return null;

    return (
        <>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', justifyContent: 'center', marginBottom: compact ? '0.75rem' : '1rem' }}>
                {figures.map(({ number, url }) => url ? (
                    <div key={number} style={{ flex: '1 1 220px', maxWidth: figures.length === 1 ? '100%' : '48%', textAlign: 'center' }}>
                        <img
                            src={url}
                            alt={`FAA Figure ${number}`}
                            style={{ maxWidth: '100%', maxHeight: compact ? '220px' : '300px', objectFit: 'contain', borderRadius: '8px', border: '1px solid var(--glass-border)', cursor: 'pointer' }}
                            onClick={() => {
                                setSelected({ url, number });
                                sfx.playSelect();
                            }}
                            onError={(e) => { e.currentTarget.style.display = 'none'; }}
                        />
                        <div style={{ marginTop: '0.35rem', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                            Figure {number}{forceModal ? '' : ' — Click to enlarge'}
                        </div>
                    </div>
                ) : (
                    <div key={number} style={{ padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px dashed rgba(245,158,11,0.5)', color: '#fbbf24', fontSize: '0.78rem' }}>
                        Figure {number} is not available yet — refer to your printed FAA supplement.
                    </div>
                ))}
            </div>
            {selected && (
                <FigureModal
                    isOpen={true}
                    onClose={() => setSelected(null)}
                    figureUrl={selected.url}
                    figureNumber={selected.number}
                />
            )}
        </>
    );
};
