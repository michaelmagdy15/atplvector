import React, { useState, useEffect, lazy, Suspense } from 'react';
import { LandingView } from './LandingView';
import { KeyboardHelp } from './KeyboardHelp';
import { useFAAProgress } from '../../hooks/useFAAProgress';
import { setProgressUserId } from '../../lib/faaProgressTracker';
import { FAAQuestion as Question, FAATestMode as TestMode, User, View } from '../../types';
import { clearQuizSession, getQuizSession, FAAQuizSession } from '../../lib/faaQuizSession';
import { pullAndMergeFaaCloudProgress } from '../../lib/faaCloudSync';
import { getFAAQuestions } from '../../lib/faaQuestionsData';
import { ArrowLeft, Sparkles, Plane, Loader2 } from 'lucide-react';
import { sfx } from '../../utils/sfx';

const QuestionView = lazy(() => import('./QuestionView').then(m => ({ default: m.QuestionView })));
const C172Hub = lazy(() => import('../c172/C172Hub').then(m => ({ default: m.C172Hub })));
const QuizMode = lazy(() => import('./QuizMode').then(m => ({ default: m.QuizMode })));
const QuizSetup = lazy(() => import('./QuizSetup').then(m => ({ default: m.QuizSetup })));
const PracticeExam = lazy(() => import('./PracticeExam').then(m => ({ default: m.PracticeExam })));
const DrillMode = lazy(() => import('./DrillMode').then(m => ({ default: m.DrillMode })));
const PPLStudyGuide = lazy(() => import('../ppl-guide/PPLStudyGuide').then(m => ({ default: m.PPLStudyGuide })));

const pplChapterTitles: Record<string, string> = {
  "1": "Aviation Fundamentals", "2": "Aircraft Systems", "3": "Aerodynamics",
  "4": "Flight Environment", "5": "Weather", "6": "Flight Instruments",
  "7": "Navigation", "8": "Cross-Country Flying", "9": "Night Flying",
  "10": "Emergency Procedures", "11": "Special Operations", "12": "Regulations & Airspace"
};
const irChapterTitles: Record<string, string> = {
  "1": "Building Professional Experience",
  "2": "Principles of Instrument Flight",
  "3": "The Flight Environment",
  "4": "Departure",
  "5": "Enroute",
  "6": "Arrival",
  "7": "Approach",
  "8": "Instrument Approaches",
  "9": "Meteorology",
  "10": "IFR Flight Considerations",
  "11": "Federal Aviation Regulations",
};
const cplChapterTitles: Record<string, string> = {
  "1": "Building Professional Experience",
  "2": "Principles of Instrument Flight",
  "3": "The Flight Environment",
  "9": "Meteorology",
  "11": "Advanced Systems",
  "12": "Aerodynamics and Performance Limitations",
  "13": "Commercial Flight Considerations",
  "14": "Commercial Maneuvers",
};
const airlineChapterTitles: Record<string, string> = {
  "1": "Performance", "2": "Meteorology", "3": "Aerodynamics",
  "4": "Flight Controls", "5": "Instrument Navigation", "6": "Weight and Balance",
  "7": "Flight Planning", "8": "Jeppesen", "9": "ATC", "10": "Propulsion System",
};

const getChapter = (id: string) => id.split('-')[1] ?? id.split('-')[0];

const getChapters = (data: Question[], titleMap: Record<string, string>) => {
  const chapterMap = new Map<string, number>();
  data.forEach((q: Question) => {
    const chap = getChapter(q.id);
    chapterMap.set(chap, (chapterMap.get(chap) || 0) + 1);
  });
  return Array.from(chapterMap.entries())
    .map(([id, total]) => ({ id, title: titleMap[id] || `Chapter ${id}`, total }))
    .sort((a, b) => parseInt(a.id) - parseInt(b.id));
};

const titleMap: Record<TestMode, Record<string, string>> = {
  ppl: pplChapterTitles, ir: irChapterTitles, cpl: cplChapterTitles, c172: {},
  airline: airlineChapterTitles,
};
const prefixMap: Record<TestMode, string> = {
  ppl: 'faa_ppl_progress', ir: 'faa_ir_progress', cpl: 'faa_cpl_progress', c172: 'faa_c172_progress',
  airline: 'faa_airline_progress',
};

type ViewMode = 'landing' | 'chapter' | 'quiz-setup' | 'quiz' | 'exam' | 'drill' | 'ppl-study';

interface FAATestGuideProps {
  onChangeView?: (view: View) => void;
  initialMode?: TestMode;
  user?: User | null;
}

export const FAATestGuide: React.FC<FAATestGuideProps> = ({ onChangeView, initialMode = 'ppl', user }) => {
  setProgressUserId(user?.id ?? null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<TestMode>(initialMode);
  const [viewMode, setViewMode] = useState<ViewMode>('landing');
  const [selectedChapter, setSelectedChapter] = useState<string | null>(null);
  const [reviewMode, setReviewMode] = useState(false);
  const [questionsData, setQuestionsData] = useState<Question[]>([]);
  const [quizQuestions, setQuizQuestions] = useState<Question[]>([]);
  const [quizCategory, setQuizCategory] = useState('all');
  const [quizResume, setQuizResume] = useState<FAAQuizSession | null>(null);
  const [examType, setExamType] = useState<'ppl' | 'ir' | 'cpl' | 'airline'>('ppl');

  // Load questions when mode changes
  useEffect(() => {
    let active = true;
    setLoading(true);
    getFAAQuestions(mode).then((questions) => {
      if (active) {
        setQuestionsData(questions);
        setLoading(false);
      }
    });
    return () => { active = false; };
  }, [mode]);

  const progressPrefix = prefixMap[mode];
  const chapters = getChapters(questionsData, titleMap[mode]);

  const { chapterProgress, reviewQuestions, resetAllProgress, resetChapterProgress, loadProgress } = useFAAProgress(
    progressPrefix, questionsData, selectedChapter, reviewMode, mode
  );

  const savedQuiz = viewMode === 'landing' ? getQuizSession(mode) : null;

  useEffect(() => {
    const onCloudSync = () => loadProgress();
    window.addEventListener('faa-cloud-sync-applied', onCloudSync);
    pullAndMergeFaaCloudProgress().then(changed => { if (changed) loadProgress(); }).catch(() => {});
    return () => window.removeEventListener('faa-cloud-sync-applied', onCloudSync);
  }, [loadProgress]);

  const handleModeSwitch = (newMode: TestMode) => {
    setMode(newMode);
    setViewMode('landing');
    setSelectedChapter(null);
    setReviewMode(false);
  };

  const handleSelectChapter = (chapter: string) => {
    setSelectedChapter(chapter);
    setReviewMode(false);
    setViewMode('chapter');
  };

  const handleSelectReview = () => {
    if (reviewQuestions.length > 0) {
      setSelectedChapter('REVIEW');
      setReviewMode(true);
      setViewMode('chapter');
    }
  };

  const handleBack = () => {
    setViewMode('landing');
    setSelectedChapter(null);
    setReviewMode(false);
    loadProgress();
  };

  const handleNavigateToQuestion = (questionId: string) => {
    const question = questionsData.find((q: Question) => q.id === questionId);
    if (question) {
      setSelectedChapter(getChapter(question.id));
      setReviewMode(false);
      setViewMode('chapter');
    }
  };

  const handleStartQuiz = (selected: Question[], category: string) => {
    clearQuizSession(mode);
    setQuizResume(null);
    setQuizQuestions(selected);
    setQuizCategory(category);
    setViewMode('quiz');
  };

  const handleResumeQuiz = () => {
    const session = getQuizSession(mode);
    if (!session) return;
    const byId = new Map(questionsData.map(q => [q.id, q]));
    const resumed = session.questionIds.map(id => byId.get(id)).filter((q): q is Question => Boolean(q));
    if (resumed.length === 0) {
      clearQuizSession(mode);
      return;
    }
    setQuizResume(session);
    setQuizQuestions(resumed);
    setQuizCategory(session.category || 'Custom Test');
    setViewMode('quiz');
  };

  const handleDiscardQuiz = () => {
    clearQuizSession(mode);
    setQuizResume(null);
  };

  const handleStartExam = (type: 'ppl' | 'ir' | 'cpl' | 'airline') => {
    setExamType(type);
    setViewMode('exam');
  };

  const handleOpenStudyGuide = () => {
    setViewMode('ppl-study');
  };

  const renderContent = () => {
    if (loading) {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '350px', gap: '1rem', color: 'var(--text-secondary)' }}>
          <Loader2 size={36} className="animate-spin" style={{ color: '#38bdf8' }} />
          <span style={{ fontSize: '0.95rem' }}>Loading FAA Question Bank...</span>
        </div>
      );
    }

    if (mode === 'c172') {
      return (
        <Suspense fallback={<div className="p-8 text-center text-slate-400">Loading Cessna 172 Hub...</div>}>
          <C172Hub onModeSwitch={handleModeSwitch} onBack={handleBack} />
        </Suspense>
      );
    }

    switch (viewMode) {
      case 'quiz':
        return (
          <Suspense fallback={<div className="p-8 text-center text-slate-400">Loading Quiz...</div>}>
            <QuizMode questions={quizQuestions} category={quizCategory} mode={mode} resumeSession={quizResume} onBack={() => { setQuizResume(null); handleBack(); }} />
          </Suspense>
        );
      case 'exam':
        return (
          <Suspense fallback={<div className="p-8 text-center text-slate-400">Loading Exam Simulator...</div>}>
            <PracticeExam questions={questionsData} mode={mode} examType={examType} onBack={handleBack} />
          </Suspense>
        );
      case 'drill':
        return (
          <Suspense fallback={<div className="p-8 text-center text-slate-400">Loading Rapid Drill...</div>}>
            <DrillMode questions={questionsData} mode={mode} chapters={chapters} onBack={handleBack} />
          </Suspense>
        );
      case 'ppl-study':
        return (
          <Suspense fallback={<div className="p-8 text-center text-slate-400">Loading PPL Study Guide...</div>}>
            <PPLStudyGuide onBack={handleBack} />
          </Suspense>
        );
      case 'quiz-setup':
        return (
          <Suspense fallback={<div className="p-8 text-center text-slate-400">Loading Setup...</div>}>
            <QuizSetup questions={questionsData} mode={mode} chapters={chapters} onStart={handleStartQuiz} onClose={handleBack} />
          </Suspense>
        );
      case 'chapter':
        return selectedChapter ? (
          <Suspense fallback={<div className="p-8 text-center text-slate-400">Loading Questions...</div>}>
            <QuestionView
              chapter={selectedChapter}
              questions={reviewMode ? reviewQuestions : questionsData.filter((q: Question) => getChapter(q.id) === selectedChapter)}
              onBack={handleBack}
              mode={mode}
              progressPrefix={progressPrefix}
            />
          </Suspense>
        ) : null;
      default:
        return (
          <LandingView
            mode={mode}
            onModeSwitch={handleModeSwitch}
            chapters={chapters}
            onSelect={handleSelectChapter}
            onReview={handleSelectReview}
            totalQuestions={questionsData.length}
            reviewCount={reviewQuestions.length}
            chapterProgress={chapterProgress}
            onResetAll={resetAllProgress}
            onResetChapter={resetChapterProgress}
            onNavigateToQuestion={handleNavigateToQuestion}
            onStartQuiz={() => setViewMode('quiz-setup')}
            savedQuiz={savedQuiz ? { answered: Object.keys(savedQuiz.answers).length, total: savedQuiz.questionIds.length, category: savedQuiz.category } : null}
            onResumeQuiz={handleResumeQuiz}
            onDiscardQuiz={handleDiscardQuiz}
            onStartExam={handleStartExam}
            onStartDrill={() => setViewMode('drill')}
            onStudyGuide={handleOpenStudyGuide}
          />
        );
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, padding: '1rem', width: '100%', maxWidth: '1440px', margin: '0 auto' }}>
      {/* Platform Navigation Breadcrumb */}
      {onChangeView && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
          <button
            onClick={() => { sfx.playSelect(); onChangeView(View.PLATFORM_DASHBOARD); }}
            onMouseEnter={() => sfx.playHover()}
            style={{
              display: 'flex', alignItems: 'center', gap: '0.4rem',
              padding: '0.4rem 0.8rem', borderRadius: '8px',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              background: 'rgba(15, 23, 42, 0.6)',
              color: '#94a3b8', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 500,
              transition: 'all 0.2s ease',
            }}
          >
            <ArrowLeft size={14} />
            <span>Back to ATPL Vector Dashboard</span>
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8rem', color: '#64748b' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#38bdf8', fontWeight: 600 }}>
              <Plane size={14} /> FAA Knowledge Center
            </span>
            <span>•</span>
            <span>Zero-Latency Offline Mode Active</span>
          </div>
        </div>
      )}

      {/* Main FAA View Content */}
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
        {renderContent()}
      </div>

      <KeyboardHelp />
    </div>
  );
};

export default FAATestGuide;
