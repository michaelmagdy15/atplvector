import React, { useState, useRef, useEffect, useCallback } from 'react';
import { X, ZoomIn, ZoomOut, RotateCw, RotateCcw, Printer, Download, Columns2 } from 'lucide-react';
import { FAAQuestion as Question } from '../../types';

export interface FigureModalItem {
    number: number;
    url?: string;
}

interface FigureModalProps {
    isOpen: boolean;
    onClose: () => void;
    figureUrl?: string;
    figureNumber?: number;
    figures?: FigureModalItem[];
    initialFigureNumber?: number;
    question?: Question;
    selectedAnswer?: string;
    answered?: boolean;
}

const controlBtnStyle: React.CSSProperties = {
    padding: '0.4rem 0.45rem',
    borderRadius: '6px',
    border: '1px solid rgba(255, 255, 255, 0.2)',
    background: 'rgba(15, 23, 42, 0.75)',
    color: 'white',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '0.25rem',
    fontSize: '0.72rem',
    fontWeight: 600,
};

interface FigurePaneProps {
    figure: FigureModalItem;
}

const FigurePane: React.FC<FigurePaneProps> = ({ figure }) => {
    const [scale, setScale] = useState(1);
    const [position, setPosition] = useState({ x: 0, y: 0 });
    const [rotation, setRotation] = useState(0);
    const [isDragging, setIsDragging] = useState(false);
    const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

    const url = figure.url || '';
    const canPan = scale > 1 || rotation !== 0;

    const handleZoomIn = useCallback(() => setScale(prev => Math.min(prev + 0.25, 5)), []);
    const handleZoomOut = useCallback(() => setScale(prev => Math.max(prev - 0.25, 0.25)), []);
    const handleReset = useCallback(() => {
        setScale(1);
        setPosition({ x: 0, y: 0 });
        setRotation(0);
    }, []);

    const handleWheel = useCallback((e: React.WheelEvent) => {
        e.preventDefault();
        if (e.deltaY < 0) handleZoomIn(); else handleZoomOut();
    }, [handleZoomIn, handleZoomOut]);

    const lastTouchDistance = useRef<number>(0);
    const handleTouchStart = useCallback((e: React.TouchEvent) => {
        if (e.touches.length === 2) {
            lastTouchDistance.current = Math.hypot(
                e.touches[0].clientX - e.touches[1].clientX,
                e.touches[0].clientY - e.touches[1].clientY
            );
        } else if (e.touches.length === 1) {
            setIsDragging(true);
            setDragStart({ x: e.touches[0].clientX - position.x, y: e.touches[0].clientY - position.y });
        }
    }, [position]);

    const handleTouchMove = useCallback((e: React.TouchEvent) => {
        if (e.touches.length === 2) {
            const distance = Math.hypot(
                e.touches[0].clientX - e.touches[1].clientX,
                e.touches[0].clientY - e.touches[1].clientY
            );
            const delta = distance - lastTouchDistance.current;
            lastTouchDistance.current = distance;
            setScale(prev => Math.max(0.25, Math.min(5, prev + delta * 0.005)));
        } else if (e.touches.length === 1 && isDragging) {
            setPosition({
                x: e.touches[0].clientX - dragStart.x,
                y: e.touches[0].clientY - dragStart.y
            });
        }
    }, [isDragging, dragStart]);

    const handleTouchEnd = useCallback(() => setIsDragging(false), []);

    const handleMouseDown = useCallback((e: React.MouseEvent) => {
        if (canPan) {
            setIsDragging(true);
            setDragStart({ x: e.clientX - position.x, y: e.clientY - position.y });
        }
    }, [canPan, position]);

    const handleMouseMove = useCallback((e: React.MouseEvent) => {
        if (isDragging) {
            setPosition({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
        }
    }, [isDragging, dragStart]);

    const handleMouseUp = useCallback(() => setIsDragging(false), []);

    const handlePrint = useCallback(() => {
        if (!url) return;
        const printWindow = window.open('', '_blank');
        if (printWindow) {
            printWindow.document.write(`
                <html>
                <head>
                    <title>FAA Figure ${figure.number}</title>
                    <style>
                        body { margin: 0; padding: 20px; display: flex; justify-content: center; align-items: center; min-height: 100vh; background: white; }
                        img { max-width: 100%; max-height: 100vh; object-fit: contain; transform: rotate(${rotation}deg); }
                        @media print { body { padding: 0; } img { max-width: 100%; } }
                    </style>
                </head>
                <body>
                    <img src="${url}" alt="FAA Figure ${figure.number}" onload="window.print();window.close();" />
                </body>
                </html>
            `);
            printWindow.document.close();
        }
    }, [url, figure.number, rotation]);

    const handleDownload = useCallback(() => {
        if (!url) return;
        const link = document.createElement('a');
        link.href = url;
        link.download = `FAA_Figure_${figure.number}.jpg`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }, [url, figure.number]);

    return (
        <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', border: '1px solid rgba(255,255,255,0.12)', borderRadius: '10px', background: 'rgba(2,6,23,0.65)', overflow: 'hidden' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem', padding: '0.35rem 0.5rem', borderBottom: '1px solid rgba(255,255,255,0.1)', flexShrink: 0, flexWrap: 'wrap' }}>
                <span style={{ color: '#e2e8f0', fontSize: '0.78rem', fontWeight: 600 }}>Figure {figure.number}</span>
                <div style={{ display: 'flex', gap: '0.3rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <button onClick={() => setRotation(r => (r + 270) % 360)} style={controlBtnStyle} title="Rotate left 90°">
                        <RotateCcw size={14} />
                    </button>
                    <button onClick={() => setRotation(r => (r + 90) % 360)} style={controlBtnStyle} title="Rotate right 90°">
                        <RotateCw size={14} />
                    </button>
                    <button onClick={handleZoomOut} style={controlBtnStyle} title="Zoom out">
                        <ZoomOut size={14} />
                    </button>
                    <span style={{ color: 'rgba(255,255,255,0.75)', fontSize: '0.72rem', minWidth: '38px', textAlign: 'center' }}>
                        {Math.round(scale * 100)}%
                    </span>
                    <button onClick={handleZoomIn} style={controlBtnStyle} title="Zoom in">
                        <ZoomIn size={14} />
                    </button>
                    <button onClick={handleReset} style={controlBtnStyle} title="Reset zoom & rotation">
                        Reset
                    </button>
                    <button onClick={handlePrint} style={controlBtnStyle} title="Print">
                        <Printer size={14} />
                    </button>
                    <button onClick={handleDownload} style={controlBtnStyle} title="Download">
                        <Download size={14} />
                    </button>
                </div>
            </div>
            <div
                style={{
                    flex: 1,
                    minHeight: 0,
                    overflow: 'hidden',
                    display: 'flex',
                    justifyContent: 'center',
                    alignItems: 'center',
                    cursor: canPan ? (isDragging ? 'grabbing' : 'grab') : 'default',
                    touchAction: 'none',
                    position: 'relative',
                }}
                onWheel={handleWheel}
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onMouseLeave={handleMouseUp}
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
            >
                {url ? (
                    <img
                        src={url}
                        alt={`FAA Figure ${figure.number}`}
                        style={{
                            maxWidth: '100%',
                            maxHeight: '100%',
                            objectFit: 'contain',
                            transform: `translate(${position.x}px, ${position.y}px) rotate(${rotation}deg) scale(${scale})`,
                            transition: isDragging ? 'none' : 'transform 0.12s ease',
                            userSelect: 'none',
                        }}
                        draggable={false}
                    />
                ) : (
                    <div style={{ padding: '1rem', color: '#fbbf24', fontSize: '0.8rem', textAlign: 'center' }}>
                        Figure {figure.number} is not available yet — refer to your printed FAA supplement.
                    </div>
                )}
            </div>
        </div>
    );
};

export const FigureModal: React.FC<FigureModalProps> = ({
    isOpen,
    onClose,
    figureUrl,
    figureNumber,
    figures,
    initialFigureNumber,
    question,
    selectedAnswer,
    answered,
}) => {
    const items: FigureModalItem[] = figures && figures.length > 0
        ? figures
        : (figureUrl && figureNumber ? [{ number: figureNumber, url: figureUrl }] : []);

    const available = items.filter(item => item.url);
    const [activeNumbers, setActiveNumbers] = useState<number[]>([]);

    // Initialise selection when opened: show a second figure side-by-side automatically when available.
    useEffect(() => {
        if (!isOpen) return;
        const initial = initialFigureNumber || figureNumber;
        const pool = available;
        if (pool.length === 0) { setActiveNumbers([]); return; }
        const first = initial && pool.some(p => p.number === initial) ? initial : pool[0].number;
        if (pool.length > 1) {
            const second = pool.find(p => p.number !== first)!.number;
            setActiveNumbers([first, second]);
        } else {
            setActiveNumbers([first]);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, initialFigureNumber, figureNumber, items.map(i => i.number).join(',')]);

    useEffect(() => {
        if (!isOpen) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, onClose]);

    if (!isOpen) return null;

    const toggleCompareFigure = (num: number) => {
        if (!available.some(a => a.number === num)) return;
        setActiveNumbers(prev => {
            if (prev.includes(num)) {
                if (prev.length === 1) return prev;
                return prev.filter(n => n !== num);
            }
            if (prev.length < 2) return [...prev, num];
            return [prev[0], num];
        });
    };

    const activeItems = activeNumbers
        .map(n => items.find(i => i.number === n))
        .filter((i): i is FigureModalItem => Boolean(i));
    // If initial state hasn't populated yet, render fallback immediately.
    const displayItems = activeItems.length > 0 ? activeItems : available.slice(0, 2);
    const title = displayItems.length > 1
        ? `Figures ${displayItems.map(i => i.number).join(' & ')}`
        : displayItems.length === 1 ? `Figure ${displayItems[0].number}` : figureNumber ? `Figure ${figureNumber}` : 'Figures';

    const options = question ? Object.entries(question.options) : [];

    return (
        <div style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            backgroundColor: 'rgba(2, 6, 23, 0.97)', zIndex: 9999,
            display: 'flex', flexDirection: 'column',
        }}>
            {/* Header */}
            <div style={{
                display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem',
                padding: '0.6rem 0.9rem', backgroundColor: 'rgba(15, 23, 42, 0.95)',
                borderBottom: '1px solid rgba(255,255,255,0.1)', flexShrink: 0, flexWrap: 'wrap',
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                    <span style={{ color: 'white', fontWeight: 600, fontSize: '0.95rem' }}>{title}</span>
                    {available.length > 1 && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', flexWrap: 'wrap' }}>
                            <span style={{ color: 'rgba(255,255,255,0.55)', fontSize: '0.72rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                                <Columns2 size={13} /> Compare:
                            </span>
                            {available.map(item => {
                                const active = activeNumbers.includes(item.number);
                                return (
                                    <button
                                        key={item.number}
                                        onClick={() => toggleCompareFigure(item.number)}
                                        title={active ? 'Remove from side-by-side view' : 'Show side by side (up to 2)'}
                                        style={{
                                            padding: '0.2rem 0.5rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 600, cursor: 'pointer',
                                            border: `1px solid ${active ? 'rgba(56,189,248,0.65)' : 'rgba(255,255,255,0.18)'}`,
                                            background: active ? 'rgba(56,189,248,0.2)' : 'rgba(255,255,255,0.05)',
                                            color: active ? '#7dd3fc' : 'rgba(255,255,255,0.7)',
                                            fontFamily: 'inherit',
                                        }}
                                    >
                                        Figure {item.number}
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>
                <button onClick={onClose} style={controlBtnStyle} title="Close (Esc)">
                    <X size={18} />
                </button>
            </div>

            {/* Body: figures + persistent question context */}
            <div style={{ flex: 1, minHeight: 0, display: 'flex', padding: '0.6rem', gap: '0.65rem', overflow: 'hidden' }} className="figure-modal-body">
                <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', gap: '0.65rem', flexWrap: 'nowrap' }} className="figure-modal-panes">
                    {displayItems.map(item => <FigurePane key={item.number} figure={item} />)}
                </div>

                {question && (
                    <aside
                        className="figure-modal-question"
                        style={{
                            width: '360px', maxWidth: '38vw', flexShrink: 0, overflowY: 'auto',
                            backgroundColor: 'rgba(15, 23, 42, 0.9)', border: '1px solid rgba(255,255,255,0.12)',
                            borderRadius: '10px', padding: '0.85rem 0.95rem',
                        }}
                    >
                        <div style={{ fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#38bdf8', marginBottom: '0.4rem' }}>
                            Question
                        </div>
                        <div style={{ color: '#f1f5f9', fontSize: '0.88rem', lineHeight: 1.45, fontWeight: 500, marginBottom: '0.75rem', whiteSpace: 'pre-wrap' }}>
                            {question.text}
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                            {options.map(([key, val]) => {
                                const isCorrect = answered && key === question.correct;
                                const isSelectedWrong = answered && selectedAnswer === key && key !== question.correct;
                                return (
                                    <div
                                        key={key}
                                        style={{
                                            display: 'flex', gap: '0.45rem', alignItems: 'flex-start',
                                            padding: '0.4rem 0.5rem', borderRadius: '7px', fontSize: '0.8rem', lineHeight: 1.4,
                                            border: `1px solid ${isCorrect ? 'rgba(16,185,129,0.65)' : isSelectedWrong ? 'rgba(239,68,68,0.65)' : 'rgba(255,255,255,0.08)'}`,
                                            background: isCorrect ? 'rgba(16,185,129,0.12)' : isSelectedWrong ? 'rgba(239,68,68,0.12)' : 'rgba(255,255,255,0.03)',
                                            color: isCorrect ? '#6ee7b7' : isSelectedWrong ? '#fca5a5' : '#cbd5e1',
                                        }}
                                    >
                                        <span style={{ fontWeight: 700, color: isCorrect ? '#34d399' : isSelectedWrong ? '#f87171' : '#94a3b8', flexShrink: 0 }}>{key}</span>
                                        <span>{String(val)}</span>
                                    </div>
                                );
                            })}
                        </div>
                        {question.id && (
                            <div style={{ marginTop: '0.75rem', fontSize: '0.68rem', color: 'rgba(148,163,184,0.7)', fontFamily: 'monospace' }}>
                                {question.id}{question.plt ? ` · ${question.plt}` : ''}
                            </div>
                        )}
                    </aside>
                )}
            </div>

            {/* Footer hints */}
            <div style={{
                padding: '0.45rem 0.75rem', backgroundColor: 'rgba(15, 23, 42, 0.95)',
                borderTop: '1px solid rgba(255,255,255,0.1)', textAlign: 'center',
                color: 'rgba(255,255,255,0.55)', fontSize: '0.72rem', flexShrink: 0,
            }}>
                Scroll to zoom • Drag to pan • Rotate with ↺ / ↻ • Press Esc to close
                {available.length > 1 ? ' • Toggle figures above to compare side by side' : ''}
            </div>

            <style>{`
                @media (max-width: 900px) {
                    .figure-modal-body { flex-direction: column; }
                    .figure-modal-question { width: 100% !important; max-width: 100% !important; max-height: 34vh; flex-shrink: 0; }
                    .figure-modal-panes { min-height: 42vh; }
                }
            `}</style>
        </div>
    );
};
