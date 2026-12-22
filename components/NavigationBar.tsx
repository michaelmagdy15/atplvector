import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { triggerHaptic } from '../lib/nativeBridge';

interface NavigationBarProps {
    canGoBack: boolean;
    canGoForward: boolean;
    onBack: () => void;
    onForward: () => void;
}

const NavigationBar: React.FC<NavigationBarProps> = ({
    canGoBack,
    canGoForward,
    onBack,
    onForward
}) => {
    const handleBack = () => {
        if (!canGoBack) return;
        triggerHaptic('selection');
        onBack();
    };

    const handleForward = () => {
        if (!canGoForward) return;
        triggerHaptic('selection');
        onForward();
    };

    return (
        <div
            className="flex items-center gap-0.5 p-0.5 rounded-xl bg-white/[0.04] border border-white/10 shrink-0"
            role="group"
            aria-label="Navigation history"
        >
            <button
                type="button"
                onClick={handleBack}
                disabled={!canGoBack}
                className={`min-w-[32px] min-h-[32px] sm:min-w-[34px] sm:min-h-[34px] flex items-center justify-center rounded-lg transition-all duration-150 ${canGoBack
                    ? 'text-slate-200 hover:text-white hover:bg-white/10 active:scale-90 cursor-pointer'
                    : 'text-slate-600/70 opacity-45 cursor-not-allowed'
                    }`}
                title="Go back (Alt+Left)"
                aria-label="Go back"
            >
                <ChevronLeft size={18} strokeWidth={2.25} />
            </button>
            <button
                type="button"
                onClick={handleForward}
                disabled={!canGoForward}
                className={`min-w-[32px] min-h-[32px] sm:min-w-[34px] sm:min-h-[34px] flex items-center justify-center rounded-lg transition-all duration-150 ${canGoForward
                    ? 'text-slate-200 hover:text-white hover:bg-white/10 active:scale-90 cursor-pointer'
                    : 'text-slate-600/70 opacity-45 cursor-not-allowed'
                    }`}
                title="Go forward (Alt+Right)"
                aria-label="Go forward"
            >
                <ChevronRight size={18} strokeWidth={2.25} />
            </button>
        </div>
    );
};

export default NavigationBar;
