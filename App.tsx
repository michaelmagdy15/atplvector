import React, { useState, useEffect } from 'react';
import { AuthStatus, View, User } from './types';
import { GamificationProvider } from './context/GamificationContext';
import { auth, db, doc, collection } from './lib/firebase';
import { bindClerkToSupabase, ensureSupabaseProfile, syncStudyTimeToSupabase } from './lib/supabase';
import { signInWithCustomToken } from 'firebase/auth';
import { useUser, useAuth, AuthenticateWithRedirectCallback } from '@clerk/clerk-react';
import { getDoc, setDoc, updateDoc, getDocs, increment, onSnapshot, query, where } from 'firebase/firestore';
import { AnimatePresence } from 'framer-motion';
import AnimatedPageWrapper from './components/AnimatedPageWrapper';
import { CourseModeProvider } from './context/CourseModeContext';
import { StudyDepthProvider } from './context/StudyDepthContext';

// Define global constant for commit hash
declare const __COMMIT_HASH__: string;

// Components
import Router from './components/Router';
const AuthView = React.lazy(() => import('./components/AuthView'));

// Critical Imports (Static)
import { Capacitor } from '@capacitor/core';
import { triggerHaptic, notifyNativeViewChange, registerNativeNavListener } from './lib/nativeBridge';
import MobileOnlyGateScreen from './components/MobileOnlyGateScreen';
import WebPreviewBanner from './components/WebPreviewBanner';
import NativeAppUnlockModal from './components/NativeAppUnlockModal';
import ContentProtection from './components/ContentProtection';
import NavigationBar from './components/NavigationBar';
import SubjectSidebar from './components/SubjectSidebar';
import TopicVideoBanner from './components/ui/TopicVideoBanner';
import { getSubjectConfig } from './data/sidebarNavigation';
import LoadingScreen from './components/LoadingScreen';
import CommandPalette from './components/CommandPalette';
import CourseModeToggle from './components/CourseModeToggle';
import { ThemeToggleButton } from './components/artcraft/SectionShell';
import { StudyDepthToggle, UniversalTopicEnhancer } from './components/lesson';
import { AutopilotTour } from './components/hubs';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './components/ui/ToastContext';
import FocusTimer from './components/study/FocusTimer';
import Scratchpad from './components/study/Scratchpad';
const PilotCheatsheetModal = React.lazy(() => import('./components/study/PilotCheatsheetModal'));
import {
    Plane as PlaneIcon, Menu, X, BookOpen, Settings, Weight,
    Users, Cloud, Compass, Wifi, TrendingUp, Map, FolderCog, Wind, Search, Activity, Calendar, Clock, Radio, Shield, Gauge, Layers
} from 'lucide-react';

const App: React.FC = () => {
    const { user: clerkUser, isLoaded: clerkLoaded } = useUser();
    const { signOut: clerkSignOut, getToken } = useAuth();
    const [user, setUser] = useState<User | null>(null);
    const [sessionInvalid, setSessionInvalid] = useState(false);
    const [currentView, setCurrentView] = useState<View>(View.PLATFORM_DASHBOARD);
    const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');
    const [studyTime, setStudyTime] = useState(0);
    const [mainMenuOpen, setMainMenuOpen] = useState(false);
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
    const [unlockModalOpen, setUnlockModalOpen] = useState(false);
    const [devBypassed, setDevBypassed] = useState(() => localStorage.getItem('atpl_dev_bypass') === 'true');
    const isSsoCallback =
        typeof window !== 'undefined' && window.location.pathname.startsWith('/sso-callback');
    const [cheatsheetOpen, setCheatsheetOpen] = useState(false);

    useEffect(() => {
        const handleOpenCheatsheet = () => setCheatsheetOpen(true);
        window.addEventListener('openCheatsheet', handleOpenCheatsheet);
        return () => window.removeEventListener('openCheatsheet', handleOpenCheatsheet);
    }, []);

    // Global Command Palette Listener
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
                e.preventDefault();
                setCommandPaletteOpen(prev => !prev);
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, []);

    const [authInitialView, setAuthInitialView] = useState<'LOGIN' | 'SIGNUP' | 'FORGOT_PASS'>('LOGIN');

    // Navigation History State (atomic stack + index mirrored in a ref to prevent stale closures)
    const MAX_HISTORY_SIZE = 50;
    const [navHistory, setNavHistory] = useState<{ stack: View[]; index: number }>({
        stack: [View.PLATFORM_DASHBOARD],
        index: 0,
    });
    const navHistoryRef = React.useRef(navHistory);
    navHistoryRef.current = navHistory;
    const ignoreNextPopRef = React.useRef(false);

    const viewHistory = navHistory.stack;
    const historyIndex = navHistory.index;
    const canGoBack = historyIndex > 0;
    const canGoForward = historyIndex < viewHistory.length - 1;

    const resetNavigationHistory = React.useCallback((initialView: View = View.PLATFORM_DASHBOARD) => {
        const next = { stack: [initialView], index: 0 };
        navHistoryRef.current = next;
        setNavHistory(next);
        setCurrentView(initialView);
        if (typeof window !== 'undefined') {
            try {
                window.history.replaceState({ atplVector: true, view: initialView, index: 0 }, '');
            } catch {
                // Ignore history API restrictions in embedded webviews
            }
        }
    }, []);

    // Scroll to top and notify native shell on view change
    useEffect(() => {
        window.scrollTo(0, 0);
        if (sidebarOpen) setSidebarOpen(false);
        notifyNativeViewChange(currentView);
    }, [currentView]);

    // Navigate to a new view (adds to app + browser history)
    const navigateTo = React.useCallback((view: View) => {
        const prev = navHistoryRef.current;
        // Don't add duplicate consecutive entries
        if (prev.stack[prev.index] === view) return;

        // Clear forward history and add new view
        const newStack = prev.stack.slice(0, prev.index + 1);
        newStack.push(view);

        // Limit history size to prevent memory issues
        if (newStack.length > MAX_HISTORY_SIZE) newStack.shift();

        const newIndex = newStack.length - 1;
        const next = { stack: newStack, index: newIndex };
        navHistoryRef.current = next;

        if (typeof window !== 'undefined') {
            try {
                window.history.pushState({ atplVector: true, view, index: newIndex }, '');
            } catch {
                // Ignore history API restrictions in embedded webviews
            }
        }

        React.startTransition(() => {
            setNavHistory(next);
            setCurrentView(view);
        });
    }, []);

    // Go back in history
    const goBack = React.useCallback(() => {
        const prev = navHistoryRef.current;
        if (prev.index <= 0) return;

        const newIndex = prev.index - 1;
        const targetView = prev.stack[newIndex];
        const next = { stack: prev.stack, index: newIndex };
        navHistoryRef.current = next;

        React.startTransition(() => {
            setNavHistory(next);
            setCurrentView(targetView);
        });

        if (typeof window !== 'undefined' && window.history.state?.atplVector && window.history.state.index > 0) {
            try {
                ignoreNextPopRef.current = true;
                window.history.back();
            } catch {
                ignoreNextPopRef.current = false;
            }
        }
    }, []);

    // Go forward in history
    const goForward = React.useCallback(() => {
        const prev = navHistoryRef.current;
        if (prev.index >= prev.stack.length - 1) return;

        const newIndex = prev.index + 1;
        const targetView = prev.stack[newIndex];
        const next = { stack: prev.stack, index: newIndex };
        navHistoryRef.current = next;

        React.startTransition(() => {
            setNavHistory(next);
            setCurrentView(targetView);
        });

        if (typeof window !== 'undefined' && window.history.state?.atplVector) {
            try {
                ignoreNextPopRef.current = true;
                window.history.forward();
            } catch {
                ignoreNextPopRef.current = false;
            }
        }
    }, []);

    // Sync with browser Back/Forward (popstate) and Alt+Left/Right shortcuts
    useEffect(() => {
        if (typeof window === 'undefined') return;

        // Seed initial history entry so popstate returns cleanly to the starting view
        if (!window.history.state?.atplVector) {
            try {
                window.history.replaceState(
                    { atplVector: true, view: navHistoryRef.current.stack[navHistoryRef.current.index], index: navHistoryRef.current.index },
                    ''
                );
            } catch {
                // Ignore history API restrictions
            }
        }

        const handlePopState = (event: PopStateEvent) => {
            if (ignoreNextPopRef.current) {
                ignoreNextPopRef.current = false;
                return;
            }

            const state = event.state;
            if (!state?.atplVector || !Object.values(View).includes(state.view as View)) {
                return;
            }

            const targetView = state.view as View;
            const prev = navHistoryRef.current;
            let next: { stack: View[]; index: number };

            if (typeof state.index === 'number' && state.index >= 0 && state.index < prev.stack.length && prev.stack[state.index] === targetView) {
                next = { stack: prev.stack, index: state.index };
            } else {
                const foundIdx = prev.stack.indexOf(targetView);
                if (foundIdx !== -1) {
                    next = { stack: prev.stack, index: foundIdx };
                } else {
                    const newStack = prev.stack.slice(0, prev.index + 1);
                    newStack.push(targetView);
                    if (newStack.length > MAX_HISTORY_SIZE) newStack.shift();
                    next = { stack: newStack, index: newStack.length - 1 };
                }
            }

            navHistoryRef.current = next;
            React.startTransition(() => {
                setNavHistory(next);
                setCurrentView(targetView);
            });
        };

        const handleNavKeyDown = (e: KeyboardEvent) => {
            if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
            const target = e.target as HTMLElement | null;
            const tag = target?.tagName?.toLowerCase();
            if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return;

            if (e.key === 'ArrowLeft') {
                e.preventDefault();
                goBack();
            } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                goForward();
            }
        };

        window.addEventListener('popstate', handlePopState);
        window.addEventListener('keydown', handleNavKeyDown);
        return () => {
            window.removeEventListener('popstate', handlePopState);
            window.removeEventListener('keydown', handleNavKeyDown);
        };
    }, [goBack, goForward]);

    // Native iOS Tab Bar Navigation Listener
    useEffect(() => {
        const unregister = registerNativeNavListener((targetView) => {
            triggerHaptic('selection');
            if (targetView && Object.values(View).includes(targetView as View)) {
                navigateTo(targetView as View);
            }
        });

        const handleTogglePortal = () => {
            triggerHaptic('light');
            setMainMenuOpen(prev => !prev);
        };
        window.addEventListener('togglePortal', handleTogglePortal);

        if (typeof window !== 'undefined') {
            const params = new URLSearchParams(window.location.search);
            const hash = window.location.hash.toLowerCase();
            const path = window.location.pathname.toLowerCase();
            if (params.get('admin') === '1' || hash === '#admin' || path === '/admin') {
                navigateTo(View.ADMIN_DASHBOARD);
            }
        }

        return () => {
            unregister();
            window.removeEventListener('togglePortal', handleTogglePortal);
        };
    }, [navigateTo]);

    const isSubjectNavView = (view: View) => {
        return getSubjectConfig(view) !== null;
    };

    // Native iOS Edge-Swipe Gesture (Swipe from left edge to open Subject Sidebar or navigate back)
    useEffect(() => {
        let touchStartX = 0;
        let touchStartY = 0;
        let isEdgeSwipe = false;

        const handleTouchStart = (e: TouchEvent) => {
            if (e.touches.length !== 1) return;
            const touch = e.touches[0];
            touchStartX = touch.clientX;
            touchStartY = touch.clientY;
            isEdgeSwipe = touchStartX < 32;
        };

        const handleTouchEnd = (e: TouchEvent) => {
            if (!isEdgeSwipe) return;
            const touch = e.changedTouches[0];
            const deltaX = touch.clientX - touchStartX;
            const deltaY = Math.abs(touch.clientY - touchStartY);

            if (deltaX > 50 && deltaY < 75) {
                const isSub = isSubjectNavView(currentView);
                if (isSub && !sidebarOpen) {
                    triggerHaptic('light');
                    setSidebarOpen(true);
                } else if (navHistoryRef.current.index > 0) {
                    triggerHaptic('light');
                    goBack();
                }
            }
            isEdgeSwipe = false;
        };

        window.addEventListener('touchstart', handleTouchStart, { passive: true });
        window.addEventListener('touchend', handleTouchEnd, { passive: true });

        return () => {
            window.removeEventListener('touchstart', handleTouchStart);
            window.removeEventListener('touchend', handleTouchEnd);
        };
    }, [currentView, sidebarOpen, goBack]);

    const [isLoading, setIsLoading] = useState(true);



    // Initial Data Fetch & Clerk Auth Listener
    useEffect(() => {
        if (!clerkLoaded) return;

        const isRecovery = window.location.search?.includes('mode=resetPassword');
        if (isRecovery) {
            setAuthInitialView('FORGOT_PASS');
        }

        if (clerkUser) {
            const email = clerkUser.primaryEmailAddress?.emailAddress || '';
            const fullName = clerkUser.fullName || [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(' ') || undefined;
            console.log("Clerk Auth State Changed:", email);

            // Bind Clerk session token to Supabase Postgres for native RLS cross-device sync
            bindClerkToSupabase(clerkUser.id, () => getToken());
            ensureSupabaseProfile(clerkUser.id, email, fullName).catch(() => {});
            
            // Sync Clerk session with Firebase Auth in the background
            const syncFirebase = async () => {
                try {
                    const token = await getToken({ template: 'integration_firebase' });
                    if (token) {
                        await signInWithCustomToken(auth, token);
                        console.log("Firebase Auth synced with Clerk successfully.");
                    }
                    } catch (err: any) {
                        const msg = err?.message || String(err);
                        if (msg.includes('firebase is disabled') || msg.includes('integration_firebase')) {
                            console.info("Firebase cloud sync skipped (Clerk Firebase integration disabled — using localStorage).");
                        } else {
                            console.warn("Could not sync Firebase Auth with Clerk:", err);
                        }
                    }
            };

            syncFirebase().finally(() => {
                fetchUserProfile(clerkUser.id, email).then(() => {
                    if (isRecovery) navigateTo(View.ACCOUNT_SETTINGS);
                });
            });
        } else {
            bindClerkToSupabase(null, null);
            setUser(null);
            resetNavigationHistory(View.PLATFORM_DASHBOARD);
            setIsLoading(false);
        }
    }, [clerkUser, clerkLoaded]);

    const fetchUserProfile = async (uid: string, email: string) => {
        try {
            // Trial configuration
            const TRIAL_DURATION_DAYS = 7;
            const TRIAL_SUBJECTS: string[] = []; // No free subjects by default

            // Get or generate local device ID
            let localDeviceId = localStorage.getItem('atpl_device_id');
            if (!localDeviceId) {
                localDeviceId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2) + Date.now().toString(36);
                localStorage.setItem('atpl_device_id', localDeviceId);
            }

            // Try to get profile from Firestore
            const cleanEmail = email.trim().toLowerCase();
            const preProvisionedDocId = `pilot_${cleanEmail.replace(/[^a-z0-9]/g, '_')}`;
            const detectedTz = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC';
            const tzLocationMap: Record<string, { country: string; city: string; code: string }> = {
                'Africa/Cairo': { country: 'Egypt', city: 'Cairo', code: 'EG' },
                'Asia/Riyadh': { country: 'Saudi Arabia', city: 'Riyadh', code: 'SA' },
                'Asia/Dubai': { country: 'United Arab Emirates', city: 'Dubai', code: 'AE' },
                'Asia/Kuwait': { country: 'Kuwait', city: 'Kuwait City', code: 'KW' },
                'Asia/Qatar': { country: 'Qatar', city: 'Doha', code: 'QA' },
                'Asia/Amman': { country: 'Jordan', city: 'Amman', code: 'JO' },
                'Europe/London': { country: 'United Kingdom', city: 'London', code: 'GB' },
                'Europe/Paris': { country: 'France', city: 'Paris', code: 'FR' },
                'Europe/Berlin': { country: 'Germany', city: 'Frankfurt', code: 'DE' },
                'America/New_York': { country: 'United States', city: 'New York', code: 'US' }
            };
            const fallbackGeo = tzLocationMap[detectedTz] || {
                country: detectedTz.includes('/') ? detectedTz.split('/')[0] : 'International',
                city: detectedTz.includes('/') ? detectedTz.split('/')[1].replace(/_/g, ' ') : 'Global',
                code: 'UN'
            };
            const vip12MonthAccounts: Record<string, { fullName: string; expiresAt: string; plan: string }> = {
                'omarwaelsaudi1907@gmail.com': {
                    fullName: 'Omar Wael Saudi',
                    expiresAt: '2027-10-28T23:59:59.000Z',
                    plan: '12_MONTHS'
                }
            };
            const vipAccount = vip12MonthAccounts[cleanEmail];
            const nowIso = new Date().toISOString();
            let preProvisionedSub: any = null;
            let preProvisionedProfile: any = null;
            try {
                if (uid !== preProvisionedDocId) {
                    const preSubSnap = await getDoc(doc(db, 'subscriptions', preProvisionedDocId));
                    if (preSubSnap.exists()) preProvisionedSub = preSubSnap.data();
                    const preProfSnap = await getDoc(doc(db, 'profiles', preProvisionedDocId));
                    if (preProfSnap.exists()) preProvisionedProfile = preProfSnap.data();
                }
            } catch (e) {
                console.warn('Pre-provisioned lookup skipped:', e);
            }
            const profileRef = doc(db, 'profiles', uid);
            const profileSnap = await getDoc(profileRef);
            let profile = profileSnap.data() as any;

            const clerkFullName =
                clerkUser?.fullName?.trim() ||
                [clerkUser?.firstName, clerkUser?.lastName].filter(Boolean).join(' ').trim();

            // Auto-create profile if missing (Self-healing for existing users)
            if (!profile) {
                console.log("Profile missing, creating new profile with trial access...");
                const trialStartDate = new Date().toISOString();

                profile = {
                    id: uid,
                    email: email,
                    full_name: vipAccount?.fullName || preProvisionedProfile?.full_name || clerkFullName || 'Pilot',
                    study_seconds: 0,
                    trial_start_date: trialStartDate,
                    trial_subjects: TRIAL_SUBJECTS,
                    is_approved: true,
                    current_device_id: localDeviceId
                };

                await setDoc(profileRef, { ...profile, last_active_at: nowIso, is_online: true, timezone: detectedTz, country: preProvisionedProfile?.country || fallbackGeo.country, city: preProvisionedProfile?.city || fallbackGeo.city, country_code: preProvisionedProfile?.country_code || fallbackGeo.code }, { merge: true });
                // Also ensure subscription exists
                const subRef = doc(db, 'subscriptions', uid);
                if (vipAccount) {
                    await setDoc(subRef, {
                        user_id: uid,
                        email: cleanEmail,
                        plan: vipAccount.plan,
                        status: 'active',
                        allowed_subjects: ['ALL'],
                        expires_at: vipAccount.expiresAt
                    }, { merge: true });
                } else {
                    await setDoc(subRef, { user_id: uid, plan: 'CUSTOM', status: 'inactive' });
                }
            } else {
                // If profile already exists, update current_device_id and ensure VIP/Clerk name if generic
                const updatedFullName =
                    vipAccount && (!profile.full_name || profile.full_name === 'Pilot')
                        ? vipAccount.fullName
                        : clerkFullName && (!profile.full_name || profile.full_name === 'Pilot')
                        ? clerkFullName
                        : profile.full_name;
                profile.full_name = updatedFullName;
                await setDoc(profileRef, { full_name: updatedFullName, current_device_id: localDeviceId, last_active_at: nowIso, is_online: true, timezone: profile.timezone || detectedTz, country: profile.country || fallbackGeo.country, city: profile.city || fallbackGeo.city, country_code: profile.country_code || fallbackGeo.code }, { merge: true });
                profile.current_device_id = localDeviceId;
            }

            // Get subscription
            const subRef = doc(db, 'subscriptions', uid);
            const subSnap = await getDoc(subRef);
            let sub = subSnap.data() as any;
            if ((!sub || sub.status !== 'active') && (preProvisionedSub?.status === 'active' || vipAccount)) {
                sub = vipAccount ? {
                    user_id: uid,
                    email: cleanEmail,
                    plan: vipAccount.plan,
                    status: 'active',
                    allowed_subjects: ['ALL'],
                    expires_at: vipAccount.expiresAt
                } : {
                    ...preProvisionedSub,
                    user_id: uid,
                    email: cleanEmail
                };
                await setDoc(subRef, sub, { merge: true });
            }
            // Background IP geolocation enrichment
            fetch('https://ipapi.co/json/')
                .then(r => r.ok ? r.json() : null)
                .then(geo => {
                    if (geo && geo.country_name) {
                        setDoc(profileRef, {
                            country: geo.country_name,
                            city: geo.city || fallbackGeo.city,
                            country_code: geo.country_code || fallbackGeo.code,
                            timezone: geo.timezone || detectedTz
                        }, { merge: true }).catch(() => {});
                    }
                })
                .catch(() => {});

            let subTier: any = 'CUSTOM';
            let allowedSubjects: string[] = []; // Default to none, must activate demo
            let status: AuthStatus = AuthStatus.VERIFIED;
            let subscriptionExpiresAt: string | undefined = undefined;

            // Check subscription status first
            let hasActiveSubscription = false;
            if (sub && sub.status === 'active') {
                if (sub.expires_at) {
                    const expiresAt = new Date(sub.expires_at);
                    if (expiresAt > new Date()) {
                        hasActiveSubscription = true;
                    }
                } else {
                    // Legacy subscription without expires_at
                    hasActiveSubscription = true;
                }
            }

            if (hasActiveSubscription) {
                status = AuthStatus.ACTIVE;
                subTier = sub.plan;
                if (sub.expires_at) subscriptionExpiresAt = sub.expires_at;

                // Set allowed subjects
                const fullAccessPlans = ['1_MONTH', '3_MONTHS', '6_MONTHS', '9_MONTHS', '12_MONTHS', 'PRO_MONTHLY', 'PRO_YEARLY'];
                if (fullAccessPlans.includes(sub.plan) || sub.plan?.includes('PRO')) {
                    allowedSubjects = ['ALL'];
                } else if (sub.plan === 'SINGLE_SUBJECT' && sub.allowed_subjects) {
                    allowedSubjects = sub.allowed_subjects;
                }
            }

            if (profile) {
                // Initialize local study time from DB
                const dbSeconds = profile.study_seconds || 0;
                setStudyTime(dbSeconds);
                localStorage.setItem(`atpl_study_seconds_${uid}`, dbSeconds.toString());

                // Check trial status if no active subscription
                let trialStartDate = profile.trial_start_date;
                let demoStartDate = profile.demo_start_date; // Check for demo
                let trialSubjects = profile.trial_subjects || TRIAL_SUBJECTS;
                let isTrialActive = false;
                let isTrialExpired = false;
                let isDemoActive = false;
                let isDemoExpired = false;

                if (trialStartDate && !hasActiveSubscription) {
                    const trialStart = new Date(trialStartDate);
                    const now = new Date();
                    const daysSinceTrialStart = Math.floor((now.getTime() - trialStart.getTime()) / (1000 * 60 * 60 * 24));

                    if (daysSinceTrialStart < TRIAL_DURATION_DAYS) {
                        isTrialActive = true;
                        allowedSubjects = trialSubjects;
                    } else {
                        isTrialExpired = true;
                    }
                }

                // Demo Logic (Overrides Trial)
                if (demoStartDate && !hasActiveSubscription) {
                    const demoStart = new Date(demoStartDate);
                    const now = new Date();
                    const hoursSinceDemoStart = (now.getTime() - demoStart.getTime()) / (1000 * 60 * 60);

                    if (hoursSinceDemoStart < 3) {
                        isDemoActive = true;
                        allowedSubjects = ['ALL']; // Full access for 3 hours
                        isTrialActive = false; // Demo takes precedence
                        isTrialExpired = false;
                    } else {
                        isDemoExpired = true;
                        isTrialActive = false;
                    }
                }

                // Determine final status
                let finalStatus: AuthStatus = status;

                const isOwner = cleanEmail === 'michaelmitry13@gmail.com' || cleanEmail === 'michaelmagdy15@gmail.com';
                const isVip = Boolean(vipAccount);
                if (isVip) {
                    subTier = vipAccount.plan;
                    allowedSubjects = ['ALL'];
                    subscriptionExpiresAt = vipAccount.expiresAt;
                    if (!profile.full_name || profile.full_name === 'Pilot') {
                        profile.full_name = vipAccount.fullName;
                    }
                }

                // Priority: ACTIVE > DEMO > FREE_TRIAL > DEMO_EXPIRED > TRIAL_EXPIRED > PENDING_APPROVAL
                if (isOwner || isVip || hasActiveSubscription) {
                    finalStatus = AuthStatus.ACTIVE;
                } else if (isDemoActive) {
                    finalStatus = AuthStatus.DEMO_PREVIEW;
                } else if (isDemoExpired) {
                    finalStatus = AuthStatus.DEMO_EXPIRED;
                } else if (isTrialActive) {
                    finalStatus = AuthStatus.FREE_TRIAL;
                } else if (isTrialExpired) {
                    finalStatus = AuthStatus.TRIAL_EXPIRED;
                } else {
                    finalStatus = AuthStatus.FREE_TRIAL;
                }

                // Gamification Logic
                let dailyGoalSeconds = profile.daily_goal_seconds || 3600;
                let dailyStudyData = profile.daily_study_data || {};
                let lastStudyDate = profile.last_study_date;
                let streakDays = profile.streak_days || 0;

                const todayDateStr = new Date().toISOString().split('T')[0];
                if (lastStudyDate) {
                    if (lastStudyDate !== todayDateStr) {
                        const yesterday = new Date();
                        yesterday.setDate(yesterday.getDate() - 1);
                        const yesterdayStr = yesterday.toISOString().split('T')[0];
                        
                        if (lastStudyDate === yesterdayStr) {
                            streakDays += 1;
                        } else {
                            streakDays = 1; // broken streak
                        }
                        lastStudyDate = todayDateStr;
                        updateDoc(doc(db, 'profiles', uid), { 
                            streak_days: streakDays,
                            last_study_date: todayDateStr
                        }).catch(err => console.warn('Failed to update streak:', err));
                    }
                } else {
                    lastStudyDate = todayDateStr;
                    streakDays = 1;
                    updateDoc(doc(db, 'profiles', uid), { 
                        streak_days: streakDays,
                        last_study_date: todayDateStr
                    }).catch(err => console.warn('Failed to update streak:', err));
                }

                setUser({
                    id: uid,
                    email: email,
                    fullName: profile.full_name,
                    status: finalStatus,
                    studySeconds: profile.study_seconds || 0,
                    streakDays: streakDays,
                    lastStudyDate: lastStudyDate,
                    dailyGoalSeconds: dailyGoalSeconds,
                    dailyStudyData: dailyStudyData,
                    subscriptionTier: isOwner ? 'OWNER' : subTier,
                    allowedSubjects: isOwner ? ['ALL'] : allowedSubjects,
                    isAdmin: isOwner ? true : profile.is_admin,
                    isApproved: true,
                    trialStartDate: trialStartDate,
                    demoStartDate: demoStartDate,
                    trialSubjects: trialSubjects,
                    subscriptionExpiresAt: subscriptionExpiresAt
                });
            } else {
                // Fallback if profile creation failed completely
                const lowerEmail = email.trim().toLowerCase();
                const isOwner = lowerEmail === 'michaelmitry13@gmail.com' || lowerEmail === 'michaelmagdy15@gmail.com';
                const isOmarVip = lowerEmail === 'omarwaelsaudi1907@gmail.com';
                const cachedSeconds = parseInt(localStorage.getItem(`atpl_study_seconds_${uid}`) || '0', 10);
                setUser({
                    id: uid,
                    email: email,
                    fullName: isOwner ? 'Michael Mitry' : isOmarVip ? 'Omar Wael Saudi' : 'Pilot',
                    status: (isOwner || isOmarVip) ? AuthStatus.ACTIVE : AuthStatus.FREE_TRIAL,
                    studySeconds: cachedSeconds,
                    subscriptionTier: isOwner ? 'OWNER' : isOmarVip ? '12_MONTHS' : 'CUSTOM',
                    allowedSubjects: (isOwner || isOmarVip) ? ['ALL'] : [],
                    isAdmin: isOwner ? true : false,
                    isApproved: true,
                    subscriptionExpiresAt: isOmarVip ? '2027-10-28T23:59:59.000Z' : undefined
                });
                setStudyTime(cachedSeconds);
            }
        } catch (error) {
            console.error('Error fetching user data:', error);
            
            // Fallback profile if Firestore read/write fails completely (e.g. offline or permission issue)
            const lowerEmail = email.trim().toLowerCase();
            const isOwner = lowerEmail === 'michaelmitry13@gmail.com' || lowerEmail === 'michaelmagdy15@gmail.com';
            const isOmarVip = lowerEmail === 'omarwaelsaudi1907@gmail.com';
            const cachedSeconds = parseInt(localStorage.getItem(`atpl_study_seconds_${uid}`) || '0', 10);
            setUser({
                id: uid,
                email: email,
                fullName: isOwner ? 'Michael Mitry' : isOmarVip ? 'Omar Wael Saudi' : 'Pilot',
                status: (isOwner || isOmarVip) ? AuthStatus.ACTIVE : AuthStatus.FREE_TRIAL,
                studySeconds: cachedSeconds,
                subscriptionTier: isOwner ? 'OWNER' : isOmarVip ? '12_MONTHS' : 'CUSTOM',
                allowedSubjects: (isOwner || isOmarVip) ? ['ALL'] : [],
                isAdmin: isOwner ? true : false,
                isApproved: true,
                subscriptionExpiresAt: isOmarVip ? '2027-10-28T23:59:59.000Z' : undefined
            });
            setStudyTime(cachedSeconds);
        } finally {
            setIsLoading(false);
        }
    };

    // Study Timer Logic with Database Persistence
    const studyTimeRef = React.useRef(studyTime);
    useEffect(() => {
        studyTimeRef.current = studyTime;
    }, [studyTime]);

    useEffect(() => {
        if (!user) return;

        let interval: ReturnType<typeof setInterval> | null = null;

        const startTimer = () => {
            if (interval) return;
            interval = setInterval(() => {
                setStudyTime(prev => {
                    const newValue = prev + 1;
                    localStorage.setItem(`atpl_study_seconds_${user.id}`, newValue.toString());
                    if (newValue % 30 === 0) {
                        const todayDateStr = new Date().toISOString().split('T')[0];
                        
                        // Update User state locally for immediate UI reflection
                        setUser(u => {
                            if (!u) return u;
                            const newDailyData = { ...u.dailyStudyData };
                            newDailyData[todayDateStr] = (newDailyData[todayDateStr] || 0) + 30;
                            return { ...u, dailyStudyData: newDailyData };
                        });

                        // Sync study time to Supabase Postgres (primary cross-device DB)
                        syncStudyTimeToSupabase(user.id, newValue).catch(() => {});

                        if (auth.currentUser) {
                            updateDoc(doc(db, 'profiles', user.id), { 
                                study_seconds: newValue,
                                last_active_at: new Date().toISOString(),
                                is_online: true,
                                [`daily_study_data.${todayDateStr}`]: increment(30)
                            }).catch(error => {
                                console.warn("Failed to auto-save study time:", error);
                            });
                        }
                    }
                    return newValue;
                });
            }, 1000);
        };

        const stopTimer = () => {
            if (interval) {
                clearInterval(interval);
                interval = null;
            }
        };

        const handleVisibility = () => {
            if (document.visibilityState === 'visible') {
                startTimer();
            } else {
                stopTimer();
                syncStudyTimeToSupabase(user.id, studyTimeRef.current).catch(() => {});
                if (auth.currentUser) {
                    updateDoc(doc(db, 'profiles', user.id), { study_seconds: studyTimeRef.current }).catch(err => console.warn('Failed to save study time on tab hide:', err));
                }
            }
        };

        if (document.visibilityState === 'visible') {
            startTimer();
        }

        document.addEventListener('visibilitychange', handleVisibility);

        return () => {
            stopTimer();
            document.removeEventListener('visibilitychange', handleVisibility);
            syncStudyTimeToSupabase(user.id, studyTimeRef.current).catch(() => {});
            if (auth.currentUser) {
                updateDoc(doc(db, 'profiles', user.id), { study_seconds: studyTimeRef.current }).catch(err => console.warn('Failed to save study time on cleanup:', err));
            }
        };
    }, [user?.id]);

    // Listen to real-time session updates to prevent concurrent device usage
    useEffect(() => {
        if (!user || user.id === 'demo-user') {
            setSessionInvalid(false);
            return;
        }

        // Exempt the platform owner account from single device limitations
        if (user.email === 'michaelmitry13@gmail.com') {
            return;
        }

        const profileRef = doc(db, 'profiles', user.id);
        const unsubscribe = onSnapshot(profileRef, (snapshot) => {
            if (snapshot.exists()) {
                const data = snapshot.data();
                const localDeviceId = localStorage.getItem('atpl_device_id');
                if (data && data.current_device_id && localDeviceId && data.current_device_id !== localDeviceId) {
                    console.log("Concurrent device session detected. Invalidating session.");
                    setSessionInvalid(true);
                }
            }
        }, (error) => {
            console.error("Error listening to session updates:", error);
        });

        return () => {
            unsubscribe();
        };
    }, [user?.id, user?.email]);

    const handleLogout = async () => {
        if (user) {
            try {
                await updateDoc(doc(db, 'profiles', user.id), { 
                    study_seconds: studyTime,
                    current_device_id: null,
                    is_online: false
                });
            } catch (err) {
                console.warn("Failed to clear device ID on logout:", err);
            }
        }
        await auth.signOut().catch(() => {});
        await clerkSignOut();
        setUser(null);
        setSessionInvalid(false);
        resetNavigationHistory(View.PLATFORM_DASHBOARD);
        setAuthInitialView('LOGIN');
    };

    const handleUserUpdate = (updatedUser: User) => {
        setUser(updatedUser);
    };

    const FREE_ACCESS_CODES = ['COMPASS', 'APTITUDE', 'PILOT_APTITUDE'];
    const isSubjectAllowed = (code: string) => {
        if (!user) return false;
        if (FREE_ACCESS_CODES.includes(code.toUpperCase())) return true;
        if (user.isAdmin) return true;
        if (user.status === AuthStatus.DEMO_PREVIEW) return true;
        if (user.allowedSubjects?.includes('ALL')) return true;
        return user.allowedSubjects?.includes(code);
    };

    if (isSsoCallback) {
        return (
            <div className="min-h-screen bg-[#030712] text-white flex flex-col items-center justify-center p-6 text-center">
                <LoadingScreen />
                <AuthenticateWithRedirectCallback
                    signInForceRedirectUrl="/"
                    signUpForceRedirectUrl="/"
                    continueSignUpUrl="/"
                />
            </div>
        );
    }

    if (isLoading) {
        return <LoadingScreen />;
    }

    if (!user) {
        return (
            <ErrorBoundary>
                <React.Suspense fallback={<LoadingScreen />}>
                    <AuthView
                        onAuthChange={setUser}
                        initialView={authInitialView}
                        onDemoLogin={() => {
                            setUser({
                                id: 'demo-user',
                                email: 'demo@atplvector.com',
                                fullName: 'Captain Demo',
                                status: AuthStatus.ACTIVE,
                                studySeconds: 3600,
                                subscriptionTier: 'PRO_MONTHLY',
                                allowedSubjects: ['ALL'],
                                isAdmin: false,
                                isApproved: true
                            });
                        }}
                    />
                </React.Suspense>
            </ErrorBoundary>
        );
    }
    if (sessionInvalid) {
        return (
            <div className="min-h-screen bg-slate-950 flex items-center justify-center p-6">
                <div className="max-w-md w-full bg-slate-900/80 backdrop-blur-xl border border-white/10 rounded-3xl p-8 text-center shadow-2xl relative overflow-hidden">
                    <div className="absolute top-0 right-0 w-32 h-32 bg-red-500/10 rounded-full blur-2xl -translate-y-1/2 translate-x-1/2 pointer-events-none"></div>
                    <div className="w-16 h-16 bg-red-500/20 rounded-full flex items-center justify-center mx-auto mb-6">
                        <svg className="w-8 h-8 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                        </svg>
                    </div>
                    <h1 className="text-2xl font-bold text-white mb-3">Session Terminated</h1>
                    <p className="text-slate-400 mb-6 text-sm leading-relaxed">
                        You have been signed out because your account is active on another device. ATPL Vector accounts are restricted to one active device at a time to prevent account sharing.
                    </p>
                    <button
                        onClick={handleLogout}
                        className="w-full py-3 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-bold transition-all border border-slate-600 shadow-lg"
                    >
                        Return to Sign In
                    </button>
                </div>
            </div>
        );
    }

    // Any signed-in user (including FREE tier / expired demo / expired trial) gets full instant access to View.EGYPTAIR_COMPASS_HUB
    if (user.status === AuthStatus.DEMO_EXPIRED && currentView !== View.EGYPTAIR_COMPASS_HUB) {
        return (
            <div className="min-h-screen bg-slate-950 flex items-center justify-center p-6">
                <div className="max-w-md w-full bg-slate-900/80 backdrop-blur-xl border border-white/10 rounded-3xl p-8 text-center shadow-2xl relative overflow-hidden">
                    <div className="absolute top-0 right-0 w-32 h-32 bg-red-500/10 rounded-full blur-2xl -translate-y-1/2 translate-x-1/2 pointer-events-none"></div>
                    <div className="w-16 h-16 bg-slate-800 rounded-full flex items-center justify-center mx-auto mb-6 border border-slate-700">
                        <Clock className="w-8 h-8 text-slate-400" />
                    </div>
                    <h1 className="text-2xl font-bold text-white mb-3">Demo Preview Ended</h1>
                    <p className="text-slate-400 mb-6">
                        We hope you enjoyed your 3-hour preview flight, <span className="text-white font-medium">{user.fullName}</span>.
                        To continue your full ATPL training, please upgrade — or keep practicing the Pilot Aptitude Suite for free.
                    </p>
                    <button
                        onClick={() => navigateTo(View.EGYPTAIR_COMPASS_HUB)}
                        className="w-full py-3 mb-3 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 rounded-xl font-bold transition-all border border-emerald-500/40 flex items-center justify-center gap-2"
                    >
                        <Compass className="w-4 h-4" />
                        Open Free Pilot Aptitude Suite
                    </button>
                    <div className="bg-slate-800/50 rounded-xl p-4 mb-6 border border-slate-700">
                        <p className="text-sm text-slate-500 font-medium mb-3">Ready to upgrade?</p>
                        <button
                            onClick={() => alert("Please contact sales@atplvector.com to upgrade your account.")}
                            className="w-full py-3 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white rounded-xl font-bold transition-all shadow-lg flex items-center justify-center gap-2"
                        >
                            Contact Sales
                        </button>
                    </div>
                    <button
                        onClick={handleLogout}
                        className="w-full py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl font-medium transition-colors border border-slate-600"
                    >
                        Sign Out
                    </button>
                </div>
            </div>
        );
    }

    if (user.status === AuthStatus.TRIAL_EXPIRED && currentView !== View.EGYPTAIR_COMPASS_HUB) {
        return (
            <div className="min-h-screen bg-slate-950 flex items-center justify-center p-6">
                <div className="max-w-md w-full bg-slate-900/80 backdrop-blur-xl border border-white/10 rounded-3xl p-8 text-center shadow-2xl">
                    <div className="w-16 h-16 bg-red-500/20 rounded-full flex items-center justify-center mx-auto mb-6">
                        <svg className="w-8 h-8 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                    </div>
                    <h1 className="text-2xl font-bold text-white mb-3">Free Trial Expired</h1>
                    <p className="text-slate-400 mb-6">
                        Your 7-day free trial has ended, <span className="text-white font-medium">{user.fullName || user.email}</span>!
                        Subscribe to continue accessing all ATPL modules — your Pilot Aptitude Tests remain free forever.
                    </p>
                    <button
                        onClick={() => navigateTo(View.EGYPTAIR_COMPASS_HUB)}
                        className="w-full py-3 mb-3 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 rounded-xl font-bold transition-all border border-emerald-500/40 flex items-center justify-center gap-2"
                    >
                        <Compass className="w-4 h-4" />
                        Open Free Pilot Aptitude Suite
                    </button>
                    <div className="bg-gradient-to-r from-blue-500/10 to-indigo-500/10 rounded-xl p-4 mb-6 border border-blue-500/20">
                        <p className="text-sm text-blue-300 font-medium mb-2">🎓 What you'll get:</p>
                        <ul className="text-xs text-slate-400 space-y-1 text-left">
                            <li>• Access to all 14 ATPL subjects</li>
                            <li>• Interactive simulators & visualizers</li>
                            <li>• AI-powered roleplay & quizzes</li>
                            <li>• Progress tracking & flashcards</li>
                        </ul>
                    </div>
                    <button
                        onClick={() => {
                            setUser({ ...user, status: AuthStatus.VERIFIED });
                            navigateTo(View.SUBSCRIPTION_MANAGEMENT);
                        }}
                        className="w-full py-3 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white rounded-xl font-bold transition-all shadow-lg mb-3"
                    >
                        View Subscription Plans
                    </button>
                    <div className="bg-slate-800/50 rounded-xl p-4 mb-4 border border-slate-700">
                        <p className="text-sm text-slate-500">Need help? Contact us at:</p>
                        <a href="mailto:support@atplvector.com" className="text-blue-400 hover:text-blue-300 font-medium">support@atplvector.com</a>
                    </div>
                    <button
                        onClick={handleLogout}
                        className="w-full py-3 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-medium transition-colors border border-slate-600"
                    >
                        Sign Out
                    </button>
                </div>
            </div>
        );
    }

    const MenuNavItem = ({ view, label, icon: Icon, color = "text-slate-300", bgColor = "bg-transparent", onClick }: any) => {
        const active = currentView === view;
        return (
            <button
                onClick={() => {
                    if (onClick) {
                        onClick();
                    } else {
                        navigateTo(view);
                    }
                    setMainMenuOpen(false);
                }}
                className={`w-full flex items-center gap-4 px-4 py-3 rounded-2xl group ${active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-white hover:bg-white/5'
                    }`}
            >
                <div className={`p-2 rounded-xl ${active ? 'bg-white/20' : `${bgColor} ${color} group-hover:bg-white/10`}`}>
                    <Icon size={18} />
                </div>
                <span className={`text-sm font-bold tracking-tight ${active ? 'text-white' : 'text-slate-300 group-hover:text-white'}`}>{label}</span>
                {active && <div className="ml-auto w-1.5 h-1.5 bg-white rounded-full"></div>}
            </button>
        );
    };

    const handleOpenSyllabus = (subjectId: string) => {
        setSelectedSubjectId(subjectId);
        navigateTo(View.SYLLABUS_VIEWER);
    };

    const subjectConfig = isSubjectNavView(currentView) ? getSubjectConfig(currentView) : null;

    const appContent = (
        <ContentProtection userId={user.id} userEmail={user.email}>
            <div className="min-h-screen min-h-[100dvh] font-sans text-ink selection:bg-blue-500/30 selection:text-white bg-dot-grid flex flex-col">
                {/* Fixed Top Header: Compact on mobile with calibrated Dynamic Island safe-area padding */}
                <div className="fixed top-0 left-0 right-0 z-50 bg-bg/92 backdrop-blur-md border-b border-line [padding-top:calc(max(env(safe-area-inset-top,0px),var(--sat,0px))+4px)] [padding-left:max(env(safe-area-inset-left,0px),var(--sal,0px))] [padding-right:max(env(safe-area-inset-right,0px),var(--sar,0px))]">
                    <WebPreviewBanner onUnlockClick={() => setUnlockModalOpen(true)} user={user} />
                    <nav className="max-w-7xl mx-auto">
                        <div className="px-2.5 sm:px-6 h-13 sm:h-16 flex items-center justify-between gap-1.5 relative">
                            {/* Left Section: Sidebar Toggle + History Back/Forward + Brand Logo */}
                            <div className="flex items-center gap-1 sm:gap-2.5 z-10 min-w-0">
                                {/* Always-visible Mobile Sidebar Button on top-left */}
                                <button
                                    onClick={() => {
                                        triggerHaptic('light');
                                        if (subjectConfig) {
                                            setSidebarOpen(!sidebarOpen);
                                        } else {
                                            setMainMenuOpen(true);
                                        }
                                    }}
                                    className="lg:hidden p-1.5 text-slate-200 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl w-9 h-9 flex items-center justify-center transition-all active:scale-90 shrink-0"
                                    aria-label="Open Navigation Sidebar"
                                    title="Open Navigation Sidebar"
                                >
                                    <Menu size={19} className="text-cyan-400" />
                                </button>

                                {subjectConfig && (
                                    <button
                                        onClick={() => {
                                            triggerHaptic('light');
                                            setMainMenuOpen(true);
                                        }}
                                        className="lg:hidden p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-xl w-9 h-9 flex items-center justify-center transition-all active:scale-90 shrink-0"
                                        aria-label="Open Mission Control Menu"
                                        title="Mission Control Menu"
                                    >
                                        <BookOpen size={17} />
                                    </button>
                                )}

                                {/* Platform-wide Back / Forward controls (always visible on mobile & desktop) */}
                                <div className="lg:order-3">
                                    <NavigationBar
                                        canGoBack={canGoBack}
                                        canGoForward={canGoForward}
                                        onBack={goBack}
                                        onForward={goForward}
                                    />
                                </div>

                                {/* Responsive Brand Logo */}
                                <div
                                    className="flex items-center space-x-2 sm:space-x-3 cursor-pointer group shrink-0 active:scale-95 transition-transform lg:order-1"
                                    onClick={() => {
                                        triggerHaptic('selection');
                                        navigateTo(View.PLATFORM_DASHBOARD);
                                    }}
                                >
                                    <div className="p-1 w-7 h-7 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-white/[0.12] via-blue-500/[0.08] to-violet-500/[0.10] backdrop-blur-xl border border-cyan-200/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_8px_24px_rgba(37,99,235,0.18)] group-hover:border-cyan-200/35 group-hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.24),0_10px_30px_rgba(34,211,238,0.22)] transition-all duration-300 group-hover:scale-105 flex items-center justify-center overflow-hidden">
                                        <img
                                            src="/brand-mark.png"
                                            alt="ATPLVector"
                                            className="w-full h-full object-contain object-center"
                                        />
                                    </div>
                                    <span className="hidden min-[420px]:inline text-sm sm:text-xl font-black tracking-tight text-white whitespace-nowrap">
                                        ATPL<span className="text-transparent bg-clip-text bg-gradient-to-r from-cyan-300 via-blue-400 to-violet-400">VECTOR</span>
                                    </span>
                                </div>

                                <div className="hidden sm:flex items-center gap-2 ml-1 lg:order-2">
                                    <div className="hidden md:block">
                                        <CourseModeToggle />
                                    </div>
                                    <div className="hidden xl:block">
                                        <StudyDepthToggle />
                                    </div>
                                    <ThemeToggleButton />
                                </div>
                            </div>

                            {/* Right Section: Actions with Apple HIG 44px touch targets */}
                            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 z-10">
                                {user.isAdmin && (
                                    <button
                                        onClick={() => {
                                            triggerHaptic('selection');
                                            navigateTo(View.ADMIN_DASHBOARD);
                                        }}
                                        className="p-2 sm:px-3 bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/30 rounded-xl transition-all flex items-center justify-center gap-1.5 min-h-[40px] active:scale-95"
                                        title="Admin Command Center"
                                    >
                                        <Shield size={16} className="text-indigo-400" />
                                        <span className="text-[10px] font-black uppercase tracking-widest hidden md:inline">Admin</span>
                                    </button>
                                )}
                                <button
                                    onClick={() => {
                                        triggerHaptic('light');
                                        setCommandPaletteOpen(true);
                                    }}
                                    className="p-2 sm:px-3 text-slate-300 hover:text-white hover:bg-white/10 rounded-xl transition-all flex items-center justify-center gap-2 border border-white/10 min-w-[40px] min-h-[40px] active:scale-90"
                                    title="Search (Ctrl+K)"
                                    aria-label="Search"
                                >
                                    <Search size={18} />
                                    <span className="text-[10px] font-bold uppercase tracking-widest hidden lg:inline">Search</span>
                                </button>

                                <div
                                    onClick={() => {
                                        triggerHaptic('selection');
                                        navigateTo(View.PROFILE);
                                    }}
                                    className="flex items-center cursor-pointer group px-0.5"
                                    title="Profile"
                                >
                                    <div className="w-8 h-8 sm:w-9 sm:h-9 bg-gradient-to-br from-slate-700 to-slate-800 rounded-xl flex items-center justify-center text-[10px] sm:text-xs font-bold text-white border border-white/10 group-hover:border-blue-500/50 transition-colors shadow-lg active:scale-90">
                                        {user.email.substring(0, 2).toUpperCase()}
                                    </div>
                                </div>

                                {/* Portal Button: Hidden on mobile (< sm:) since Mission tab is already in the native bottom bar */}
                                <button
                                    onClick={() => {
                                        triggerHaptic('light');
                                        setMainMenuOpen(true);
                                    }}
                                    className="hidden sm:flex px-2.5 py-2 sm:px-3.5 sm:py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl shadow-lg shadow-blue-500/25 transition-all items-center gap-1.5 sm:gap-2 group active:scale-95 min-h-[40px]"
                                    aria-label="Open Mission Control Portal"
                                >
                                    <Menu size={18} className="sm:w-5 sm:h-5 group-hover:rotate-180 transition-transform duration-500" />
                                    <span className="text-xs font-bold uppercase tracking-wider hidden sm:inline">Portal</span>
                                </button>
                            </div>
                        </div>
                    </nav>
                </div>

                {/* Mobile Subject Sidebar: z-[70] so it sits ABOVE the navbar z-50 */}
                {subjectConfig && sidebarOpen && (
                    <div className="fixed inset-0 z-[70] lg:hidden">
                        <div
                            className="absolute inset-0 bg-black/80 backdrop-blur-sm animate-in fade-in duration-300"
                            onClick={() => {
                                triggerHaptic('light');
                                setSidebarOpen(false);
                            }}
                        ></div>
                        <div className="absolute top-0 left-0 bottom-0 w-80 max-w-[85vw] bg-slate-900 border-r border-slate-700/80 [padding-top:calc(max(env(safe-area-inset-top,0px),var(--sat,0px))+6px)] [padding-bottom:calc(max(env(safe-area-inset-bottom,0px),var(--sab,0px))+4.5rem)] animate-in slide-in-from-left duration-300 ease-out flex flex-col shadow-2xl">
                            <SubjectSidebar
                                config={subjectConfig}
                                currentView={currentView}
                                onNavigate={(v) => {
                                    triggerHaptic('selection');
                                    navigateTo(v);
                                    setSidebarOpen(false);
                                }}
                                onClose={() => {
                                    triggerHaptic('light');
                                    setSidebarOpen(false);
                                }}
                            />
                        </div>
                    </div>
                )}

                <main className="flex-1 w-full [padding-top:calc(max(env(safe-area-inset-top,0px),var(--sat,0px))+3.75rem)] sm:[padding-top:calc(max(env(safe-area-inset-top,0px),var(--sat,0px))+5.5rem)] [padding-bottom:calc(max(env(safe-area-inset-bottom,0px),var(--sab,0px))+5rem)] [padding-left:max(env(safe-area-inset-left,0px),var(--sal,0px),1rem)] [padding-right:max(env(safe-area-inset-right,0px),var(--sar,0px),1rem)]">
                    <div className="max-w-7xl mx-auto flex gap-8">
                        {subjectConfig && (
                            <div className="hidden lg:block w-64 shrink-0 sticky top-[calc(max(env(safe-area-inset-top,0px),var(--sat,0px))+5rem)] h-[calc(100vh-max(env(safe-area-inset-top,0px),var(--sat,0px))-7rem)]">
                                <SubjectSidebar
                                    config={subjectConfig}
                                    currentView={currentView}
                                    onNavigate={navigateTo}
                                />
                            </div>
                        )}

                        <div key={currentView} className="flex-1 min-w-0 animate-in fade-in duration-200">
                            <ErrorBoundary>
                                <TopicVideoBanner currentView={currentView} onNavigate={navigateTo} />
                                <UniversalTopicEnhancer currentView={currentView} onNavigate={navigateTo}>
                                    <React.Suspense fallback={<LoadingScreen />}>
                                        <Router
                                            currentView={currentView}
                                            user={user}
                                            studyTime={studyTime}
                                            navigateTo={navigateTo}
                                            handleLogout={handleLogout}
                                            handleUserUpdate={handleUserUpdate}
                                            handleOpenSyllabus={handleOpenSyllabus}
                                            isSubjectAllowed={isSubjectAllowed}
                                            goBack={goBack}
                                            goForward={goForward}
                                            selectedSubjectId={selectedSubjectId}
                                        />
                                    </React.Suspense>
                                </UniversalTopicEnhancer>
                            </ErrorBoundary>
                        </div>
                    </div>
                </main>

                <footer className="w-full py-6 text-center z-10 relative pointer-events-none">
                    <p className="text-slate-600 text-[10px] font-mono tracking-widest uppercase opacity-40 hover:opacity-100 transition-opacity duration-300 select-none">
                        Build: <span className="text-slate-500">{typeof __COMMIT_HASH__ !== 'undefined' ? __COMMIT_HASH__ : 'Loading...'}</span>
                    </p>
                </footer>

                {mainMenuOpen && (
                    <div className="fixed inset-0 z-[9999] flex justify-start sm:justify-end pointer-events-auto">
                        <div
                            className="absolute inset-0 bg-slate-950/70 backdrop-blur-md animate-in fade-in duration-300"
                            onClick={() => setMainMenuOpen(false)}
                        ></div>
                        <div className="relative w-[86vw] max-w-sm bg-slate-900 border-r sm:border-r-0 sm:border-l border-white/10 shadow-2xl animate-in slide-in-from-left sm:slide-in-from-right duration-300 flex flex-col h-full [padding-top:max(env(safe-area-inset-top,0px),var(--sat,0px))] [padding-bottom:max(env(safe-area-inset-bottom,0px),var(--sab,0px))]">
                            <div className="p-4 sm:p-6 border-b border-white/5 flex items-center justify-between">
                                <div className="flex items-center gap-3">
                                    <div className="p-2 bg-blue-500/20 rounded-xl">
                                        <PlaneIcon className="text-blue-400" size={20} />
                                    </div>
                                    <span className="font-black text-white tracking-tight text-base sm:text-lg">MISSION CONTROL</span>
                                </div>
                                <button
                                    onClick={() => setMainMenuOpen(false)}
                                    className="p-2.5 text-slate-400 hover:text-white hover:bg-white/10 rounded-xl transition-colors min-w-[44px] min-h-[44px] flex items-center justify-center active:scale-95"
                                    aria-label="Close Portal"
                                >
                                    <X size={20} />
                                </button>
                            </div>

                            <div className="flex-1 overflow-y-auto p-4 space-y-6 overscroll-contain">
                                <div>
                                    <h3 className="px-4 text-[10px] font-bold text-slate-500 uppercase tracking-[0.2em] mb-3">Principal</h3>
                                    <div className="space-y-1">
                                        <MenuNavItem icon={PlaneIcon} label="Hangar" view={View.PLATFORM_DASHBOARD} />
                                        <MenuNavItem icon={BookOpen} label="Syllabus" view={View.SYLLABUS_VIEWER} onClick={() => {
                                            setSelectedSubjectId('');
                                            navigateTo(View.SYLLABUS_VIEWER);
                                        }} />
                                        <MenuNavItem icon={TrendingUp} label="Progress" view={View.PROGRESS_DASHBOARD} />
                                    </div>
                                </div>

                                <div>
                                    <h3 className="px-4 text-[10px] font-bold text-slate-500 uppercase tracking-[0.2em] mb-3">ATPL Subjects (010–090)</h3>
                                    <div className="grid grid-cols-2 gap-1.5 px-2">
                                        {[
                                            { code: '010', name: 'Air Law', view: View.AIR_LAW_HOME },
                                            { code: '021', name: 'AGK Systems', view: View.AGK_SYSTEMS_HOME },
                                            { code: '022', name: 'Instruments', view: View.INST_HOME },
                                            { code: '031', name: 'Mass & Bal', view: View.MASS_BAL_HOME },
                                            { code: '032', name: 'Performance', view: View.PERF_HOME },
                                            { code: '033', name: 'Flight Plan', view: View.FLIGHT_PLAN_HOME },
                                            { code: '040', name: 'Human Perf', view: View.HPL_HOME },
                                            { code: '050', name: 'Meteorology', view: View.MET_HOME },
                                            { code: '061', name: 'Gen Nav', view: View.GEN_NAV_HOME },
                                            { code: '062', name: 'Radio Nav', view: View.RADIO_NAV_HOME },
                                            { code: '070', name: 'Ops Proc', view: View.OPS_PROC_HOME },
                                            { code: '081', name: 'Principles', view: View.POF_HOME },
                                            { code: '090', name: 'VFR/IFR Comms', view: View.COMMS_HOME },
                                            { code: 'PPL', name: 'PPL Track', view: View.PPL_DASHBOARD },
                                        ].map((s) => (
                                            <button
                                                key={s.code}
                                                onClick={() => {
                                                    navigateTo(s.view);
                                                    setMainMenuOpen(false);
                                                }}
                                                className={`flex items-center gap-2 px-2.5 py-2 rounded-xl text-left border transition-all ${
                                                    currentView === s.view
                                                        ? 'bg-blue-600/25 border-blue-500/50 text-white'
                                                        : 'bg-white/[0.03] border-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                                                }`}
                                            >
                                                <span className="text-[10px] font-mono font-black px-1.5 py-0.5 rounded bg-blue-500/20 text-cyan-300">
                                                    {s.code}
                                                </span>
                                                <span className="text-xs font-bold truncate">{s.name}</span>
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div>
                                    <h3 className="px-4 text-[10px] font-bold text-slate-500 uppercase tracking-[0.2em] mb-3">Study Suite</h3>
                                    <div className="space-y-1 grid grid-cols-1">
                                        <MenuNavItem icon={Search} label="Question Bank" view={View.QUESTION_BANK} color="text-purple-400" bgColor="bg-purple-500/10" />
                                        <MenuNavItem icon={Shield} label="RTFQ Exam Defense" view={View.RTFQ_TRAINER} color="text-amber-400" bgColor="bg-amber-500/10" />
                                        <MenuNavItem icon={Layers} label="Foundations Hub" view={View.FOUNDATIONS_HUB} color="text-amber-400" bgColor="bg-amber-500/10" />
                                        <MenuNavItem icon={Map} label="Study Guide" view={View.STUDY_GUIDE} color="text-blue-400" bgColor="bg-blue-500/10" />
                                        <MenuNavItem icon={Activity} label="Concept Lab" view={View.CONCEPT_LAB} color="text-cyan-400" bgColor="bg-cyan-500/10" />
                                        <MenuNavItem icon={Calendar} label="Exam Planner" view={View.EXAM_PLANNER} color="text-indigo-400" bgColor="bg-indigo-500/10" />
                                        <MenuNavItem icon={FolderCog} label="Flashcards" view={View.FLASHCARDS} />
                                    </div>
                                </div>

                                <div>
                                    <h3 className="px-4 text-[10px] font-bold text-slate-500 uppercase tracking-[0.2em] mb-3">FAA & Flight Deck</h3>
                                    <div className="space-y-1 grid grid-cols-1">
                                        <MenuNavItem icon={Compass} label="Pilot Aptitude Suite (Free)" view={View.EGYPTAIR_COMPASS_HUB} color="text-emerald-400" bgColor="bg-emerald-500/10" />
                                        <MenuNavItem icon={Shield} label="FAA Test Guide" view={View.FAA_TEST_GUIDE} color="text-sky-400" bgColor="bg-sky-500/10" />
                                        <MenuNavItem icon={Gauge} label="C172 Flight Deck Hub" view={View.C172_HUB} color="text-emerald-400" bgColor="bg-emerald-500/10" />
                                        <MenuNavItem icon={BookOpen} label="FAA PPL Study Guide" view={View.FAA_PPL_STUDY_GUIDE} color="text-amber-400" bgColor="bg-amber-500/10" />
                                    </div>
                                </div>

                                <div>
                                    <h3 className="px-4 text-[10px] font-bold text-slate-500 uppercase tracking-[0.2em] mb-3">Management</h3>
                                    <div className="space-y-1">
                                        <MenuNavItem icon={Settings} label="Subscription Plan" view={View.SUBSCRIPTION_MANAGEMENT} />
                                        {user.isAdmin && <MenuNavItem icon={TrendingUp} label="Admin Dashboard" view={View.ADMIN_DASHBOARD} color="text-red-400" />}
                                        <button
                                            onClick={handleLogout}
                                            className="w-full flex items-center gap-3 px-4 py-3 text-slate-400 hover:text-red-400 hover:bg-red-500/5 rounded-xl transition-all"
                                        >
                                            <X size={18} />
                                            <span className="text-sm font-medium">Safe Exit (Sign Out)</span>
                                        </button>
                                    </div>
                                </div>
                            </div>

                            <div className="p-4 sm:p-6 border-t border-white/5 bg-slate-950/50 pb-6">
                                <div className="flex items-center gap-4">
                                    <div className="w-10 h-10 bg-slate-800 rounded-xl border border-white/10 flex items-center justify-center font-bold text-blue-400">
                                        {user.email.substring(0, 2).toUpperCase()}
                                    </div>
                                    <div>
                                        <div className="text-sm font-bold text-white">{user.fullName || 'Aviator'}</div>
                                        <div className="text-[10px] text-slate-500 font-mono">{user.email}</div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </ContentProtection>
    );

    return (
        <CourseModeProvider initialTrack={user?.licenceTrack}>
            <StudyDepthProvider>
                <ToastProvider>
                    <GamificationProvider>
                        {appContent}
                        {user && (
                            <>
                                <FocusTimer />
                                <Scratchpad />
                                {cheatsheetOpen && (
                                    <React.Suspense fallback={null}>
                                        <PilotCheatsheetModal
                                            isOpen={cheatsheetOpen}
                                            onClose={() => setCheatsheetOpen(false)}
                                        />
                                    </React.Suspense>
                                )}
                                <CommandPalette
                                    isOpen={commandPaletteOpen}
                                    onClose={() => setCommandPaletteOpen(false)}
                                    onNavigate={navigateTo}
                                />
                            </>
                        )}
                        <NativeAppUnlockModal 
                            isOpen={unlockModalOpen} 
                            onClose={() => setUnlockModalOpen(false)} 
                        />
                        <AutopilotTour currentView={currentView} />
                    </GamificationProvider>
                </ToastProvider>
            </StudyDepthProvider>
        </CourseModeProvider>
    );
};

export default App;
