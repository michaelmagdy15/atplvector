import React, { useState, useEffect, useCallback } from 'react';
import { ArrowLeft, CheckCircle2, XCircle, Clock, RotateCcw, Bookmark, BookmarkCheck } from 'lucide-react';
import { FAAQuestion as Question } from '../../types';
import { QuestionOptions } from './QuestionOptions';
import { QuestionNavigator } from './QuestionNavigator';
import { QuestionFigures } from './QuestionFigures';
import { QuestionExplanation } from './QuestionExplanation';
import { recordQuestionAnswer, recordExam } from '../../lib/faaProgressTracker';
import { FAAQuizSession, saveQuizSession, clearQuizSession } from '../../lib/faaQuizSession';
import { toggleBookmark, isBookmarked } from '../../lib/faaBookmarks';
import { sfx } from '../../utils/sfx';

interface QuizModeProps {
  questions: Question[];
  category: string;
  mode: string;
  resumeSession?: FAAQuizSession | null;
  onBack: () => void;
}

export const QuizMode: React.FC<QuizModeProps> = ({ questions, category, mode, resumeSession, onBack }) => {
  const [activeQuestions, setActiveQuestions] = useState<Question[]>(() => questions);
  const initialIndex = resumeSession?.currentIndex ?? 0;
  const [currentIndex, setCurrentIndex] = useState(() => Math.max(0, Math.min(initialIndex, Math.max(0, questions.length - 1))));
  const [answers, setAnswers] = useState<Record<string, string>>(() => resumeSession?.answers ? { ...resumeSession.answers } : {});
  const [showResults, setShowResults] = useState(false);
  const [startedAt, setStartedAt] = useState<number>(() => resumeSession?.startedAt ?? Date.now());
  const [questionStartTime, setQuestionStartTime] = useState<number>(Date.now());
  const [now, setNow] = useState<number>(Date.now());
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [, setBookmarkTick] = useState(0);

  const question = activeQuestions[currentIndex];
  const answered = question ? answers[question.id] !== undefined : false;
  const bookmarked = question ? isBookmarked(question.id, mode) : false;

  useEffect(() => {
    if (showResults) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [showResults]);

  // Persist active session so the user can leave and resume the custom test.
  useEffect(() => {
    if (showResults || activeQuestions.length === 0) return;
    saveQuizSession(mode, {
      questionIds: activeQuestions.map(q => q.id),
      answers,
      currentIndex,
      startedAt,
      category,
    });
  }, [activeQuestions, answers, currentIndex, startedAt, category, mode, showResults]);

  const handleSelect = useCallback((key: string) => {
    if (!question || answered) return;
    const isNowCorrect = key === question.correct;
    if (isNowCorrect) sfx.playCorrect(); else sfx.playIncorrect();
    const elapsed = Math.round((Date.now() - questionStartTime) / 1000);
    setAnswers(prev => ({ ...prev, [question.id]: key }));
    recordQuestionAnswer({
      questionId: question.id, mode, isCorrect: isNowCorrect,
      timeSeconds: elapsed, timestamp: new Date().toISOString(),
      category: question.category,
    });
  }, [question, answered, questionStartTime, mode]);

  const handleNext = useCallback(() => {
    if (currentIndex < activeQuestions.length - 1) {
      setCurrentIndex(prev => prev + 1);
      setQuestionStartTime(Date.now());
      sfx.playSelect();
    }
  }, [currentIndex, activeQuestions.length]);

  const handlePrev = useCallback(() => {
    if (currentIndex > 0) {
      setCurrentIndex(prev => prev - 1);
      setQuestionStartTime(Date.now());
      sfx.playSelect();
    }
  }, [currentIndex]);

  const jumpTo = useCallback((idx: number) => {
    setCurrentIndex(Math.max(0, Math.min(idx, activeQuestions.length - 1)));
    setQuestionStartTime(Date.now());
    sfx.playSelect();
  }, [activeQuestions.length]);

  const correctCount = activeQuestions.filter(q => answers[q.id] === q.correct).length;
  const incorrectQuestions = activeQuestions.filter(q => answers[q.id] !== q.correct);
  const accuracy = activeQuestions.length > 0 ? Math.round((correctCount / activeQuestions.length) * 100) : 0;

  const handleFinish = useCallback(() => {
    const unanswered = activeQuestions.length - activeQuestions.filter(q => answers[q.id] !== undefined).length;
    if (unanswered > 0 && !window.confirm(`You still have ${unanswered} unanswered question${unanswered === 1 ? '' : 's'}. Submit anyway?`)) {
      return;
    }
    const elapsed = Math.round((Date.now() - startedAt) / 1000);
    recordExam({
      mode,
      type: 'quiz',
      date: new Date().toISOString(),
      totalQuestions: activeQuestions.length,
      correctAnswers: correctCount,
      timeSpentSeconds: elapsed,
      passed: accuracy >= 70,
      category,
    });
    clearQuizSession(mode);
    setShowResults(true);
    sfx.playCorrect();
  }, [startedAt, mode, activeQuestions, answers, correctCount, accuracy, category]);

  const resetWith = (list: Question[]) => {
    if (list.length === 0) return;
    setActiveQuestions(list);
    setAnswers({});
    setCurrentIndex(0);
    setStartedAt(Date.now());
    setQuestionStartTime(Date.now());
    setShowResults(false);
    setIsMobileNavOpen(false);
    clearQuizSession(mode);
    sfx.playSelect();
  };

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
      if (showResults) return;
      if (e.key === 'ArrowRight' || e.key === 'Enter') handleNext();
      else if (e.key === 'ArrowLeft') handlePrev();
      else if (!answered && ['A', 'B', 'C', 'D'].includes(e.key.toUpperCase())) {
        handleSelect(e.key.toUpperCase());
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [answered, handleNext, handlePrev, handleSelect, showResults]);

  const elapsed = Math.max(0, Math.round((now - startedAt) / 1000));
  const minutes = Math.floor(elapsed / 60);
  const seconds = elapsed % 60;

  if (showResults) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flex: 1, padding: '2rem 1rem', overflowY: 'auto' }}>
        <div className="glass-card" style={{ width: '100%', maxWidth: '640px', textAlign: 'center', padding: '2rem' }}>
          <div style={{ fontSize: '3rem', fontWeight: 700, color: accuracy >= 70 ? 'var(--success-color)' : 'var(--error-color)', marginBottom: '0.5rem' }}>
            {accuracy}%
          </div>
          <div style={{ fontSize: '1.2rem', fontWeight: 600, marginBottom: '1.5rem' }}>
            {accuracy >= 70 ? 'Great Job!' : 'Keep Practicing!'}
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: '2rem', marginBottom: '1.5rem' }}>
            <div><span style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--success-color)' }}>{correctCount}</span><br /><span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Correct</span></div>
            <div><span style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--error-color)' }}>{activeQuestions.length - correctCount}</span><br /><span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Wrong / Skipped</span></div>
            <div><span style={{ fontSize: '1.5rem', fontWeight: 700, color: '#38bdf8' }}>{minutes}:{seconds.toString().padStart(2, '0')}</span><br /><span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Time</span></div>
          </div>

          <div style={{ textAlign: 'left', marginBottom: '1.5rem', maxHeight: '380px', overflowY: 'auto' }}>
            {activeQuestions.map((q, i) => {
              const userAns = answers[q.id];
              const wasCorrect = userAns === q.correct;
              return (
                <div key={q.id} style={{ padding: '0.65rem 0', borderBottom: '1px solid var(--glass-border)', fontSize: '0.8rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.2rem' }}>
                    {wasCorrect ? <CheckCircle2 size={12} color="#10b981" /> : <XCircle size={12} color="#ef4444" />}
                    <span style={{ fontWeight: 600 }}>Q{i + 1}</span>
                    <span style={{ color: 'var(--text-secondary)' }}>— {q.text.slice(0, 70)}{q.text.length > 70 ? '...' : ''}</span>
                  </div>
                  {!wasCorrect && (
                    <div style={{ paddingLeft: '1.2rem', color: 'var(--text-secondary)' }}>
                      Your answer: <span style={{ color: '#ef4444' }}>{userAns || 'Not answered'}</span> · Correct: <span style={{ color: '#10b981' }}>{q.correct}{q.options[q.correct] ? ` — ${q.options[q.correct]}` : ''}</span>
                      {q.explanation && (
                        <div style={{ marginTop: '0.3rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>{q.explanation}</div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button className="btn-secondary" onClick={onBack} style={{ flex: 1, minWidth: '120px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}>
              <ArrowLeft size={16} /> Back
            </button>
            {incorrectQuestions.length > 0 && (
              <button className="btn-secondary" onClick={() => resetWith(incorrectQuestions)} style={{ flex: 1, minWidth: '120px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}>
                <XCircle size={16} /> Retest {incorrectQuestions.length} Wrong
              </button>
            )}
            <button className="btn-primary" onClick={() => resetWith(questions)} style={{ flex: 1, minWidth: '120px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}>
              <RotateCcw size={16} /> Retry All
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!question) return null;

  return (
    <div style={{ display: 'flex', gap: '1.5rem', flex: 1, minHeight: 0 }}>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
        {/* Header */}
        <div className="quiz-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', flexShrink: 0, flexWrap: 'wrap', gap: '0.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button className="btn-secondary" onClick={onBack} style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', padding: '0.4rem 0.8rem', fontSize: '0.85rem' }}>
              <ArrowLeft size={14} /> Save &amp; Exit
            </button>
            <span className="chip" style={{ background: 'rgba(56, 189, 248, 0.12)', color: '#38bdf8', borderColor: 'rgba(56, 189, 248, 0.25)', fontSize: '0.75rem' }}>
              {category}
            </span>
            <button
              className="btn-secondary"
              onClick={() => { toggleBookmark(question.id, mode); setBookmarkTick(t => t + 1); sfx.playSelect(); }}
              title={bookmarked ? 'Remove bookmark' : 'Bookmark this question'}
              style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', padding: '0.35rem 0.6rem', fontSize: '0.75rem', color: bookmarked ? '#f59e0b' : undefined }}
            >
              {bookmarked ? <BookmarkCheck size={13} /> : <Bookmark size={13} />}
              {bookmarked ? 'Saved' : 'Save'}
            </button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span className="chip" style={{ fontSize: '0.75rem' }}><Clock size={11} /> {minutes}:{seconds.toString().padStart(2, '0')}</span>
            <span className="chip" style={{ fontSize: '0.75rem' }}>{currentIndex + 1}/{activeQuestions.length}</span>
          </div>
        </div>

        {/* Progress bar */}
        <div style={{ height: '4px', borderRadius: '2px', background: 'rgba(255,255,255,0.05)', marginBottom: '1rem', overflow: 'hidden', flexShrink: 0 }}>
          <div style={{ width: `${((currentIndex + 1) / activeQuestions.length) * 100}%`, height: '100%', background: 'linear-gradient(90deg, #38bdf8, #a78bfa)', transition: 'width 0.3s ease' }} />
        </div>

        {/* Question */}
        <div className="glass-card" style={{ flex: 1, overflowY: 'auto', padding: '1rem' }}>
          <div style={{ marginBottom: '0.5rem', display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
            <span className="chip" style={{ fontSize: '0.75rem' }}>{question.plt}</span>
            {question.figureRef && <span className="chip" style={{ fontSize: '0.75rem', background: 'rgba(16, 185, 129, 0.12)', color: 'var(--success-color)', borderColor: 'rgba(16, 185, 129, 0.25)' }}>Figure {question.figureRef}{question.figureRefs && question.figureRefs.length > 1 ? ' +' + (question.figureRefs.length - 1) : ''}</span>}
          </div>
          <QuestionFigures mode={mode} question={question} answered={answered} selectedAnswer={answers[question.id]} />
          <h2 style={{ fontSize: '1.1rem', lineHeight: 1.4, marginBottom: '1rem' }}>{question.text}</h2>
          <QuestionOptions question={question} answered={answered} selectedAnswers={answers} handleSelect={handleSelect} />
          {answered && (
            <QuestionExplanation question={question} isCorrect={answers[question.id] === question.correct} timeSpentSeconds={Math.round((Date.now() - questionStartTime) / 1000)} />
          )}
        </div>

        {/* Navigation */}
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.75rem', flexShrink: 0, gap: '0.5rem' }}>
          <button className="btn-secondary" onClick={handlePrev} disabled={currentIndex === 0}
            style={{ opacity: currentIndex === 0 ? 0.5 : 1, flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0.6rem' }}>
            Previous
          </button>
          {currentIndex === activeQuestions.length - 1 ? (
            <button className="btn-primary" onClick={handleFinish}
              style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.3rem', padding: '0.6rem' }}>
              Finish
            </button>
          ) : (
            <button className="btn-primary" onClick={handleNext}
              style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0.6rem' }}>
              Next
            </button>
          )}
        </div>
      </div>

      <QuestionNavigator
        questions={activeQuestions}
        currentIndex={currentIndex}
        selectedAnswers={answers}
        isMobileNavOpen={isMobileNavOpen}
        setIsMobileNavOpen={setIsMobileNavOpen}
        setCurrentIndex={jumpTo}
      />
    </div>
  );
};
