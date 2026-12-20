import React, { useState, useEffect } from 'react';
import { User } from '../types';
import { useUser, useAuth } from '@clerk/clerk-react';
import { auth, db, doc } from '../lib/firebase';
import { updateDoc } from 'firebase/firestore';
import {
  Settings,
  Lock,
  Mail,
  Save,
  AlertTriangle,
  ArrowLeft,
  CheckCircle,
  User as UserIcon,
  LogOut,
  ShieldCheck,
  Eye,
  EyeOff,
} from 'lucide-react';

interface Props {
  user: User;
  onBack: () => void;
}

const AccountSettings: React.FC<Props> = ({ user, onBack }) => {
  const { user: clerkUser, isLoaded } = useUser();
  const { signOut } = useAuth();

  const [fullName, setFullName] = useState(user.fullName || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [loading, setLoading] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (clerkUser) {
      const name =
        clerkUser.fullName?.trim() ||
        [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(' ').trim();
      if (name) setFullName(name);
    }
  }, [clerkUser]);

  const emailVerified =
    clerkUser?.primaryEmailAddress?.verification?.status === 'verified';
  const hasPassword = Boolean(clerkUser?.passwordEnabled);

  const handleUpdateProfile = async () => {
    setLoading(true);
    setMsg(null);

    try {
      if (!isLoaded || !clerkUser) {
        throw new Error('Authentication session is still loading. Please try again.');
      }

      const trimmedName = fullName.trim();
      if (trimmedName) {
        const parts = trimmedName.split(/\s+/);
        const firstName = parts[0] || '';
        const lastName = parts.slice(1).join(' ');
        await clerkUser.update({
          firstName,
          lastName,
        });
        updateDoc(doc(db, 'profiles', user.id), {
          full_name: trimmedName,
        }).catch(() => {});
      }

      if (newPassword || confirmPassword) {
        if (newPassword.length < 8) {
          throw new Error('New password must be at least 8 characters long.');
        }
        if (newPassword !== confirmPassword) {
          throw new Error('New passwords do not match.');
        }
        if (hasPassword && !currentPassword) {
          throw new Error('Please enter your current password to set a new password.');
        }

        await clerkUser.updatePassword({
          ...(hasPassword ? { currentPassword } : {}),
          newPassword,
          signOutOfOtherSessions: true,
        });
      }

      setMsg({
        type: 'success',
        text: newPassword
          ? 'Profile & password updated successfully. Other sessions have been signed out.'
          : 'Profile updated successfully.',
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (error: any) {
      const detail =
        error?.errors?.[0]?.longMessage ||
        error?.errors?.[0]?.message ||
        error?.message ||
        'Failed to update account settings.';
      setMsg({ type: 'error', text: detail });
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await updateDoc(doc(db, 'profiles', user.id), {
        current_device_id: null,
        is_online: false,
      }).catch(() => {});
      await auth.signOut().catch(() => {});
      await signOut();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto p-6 md:p-8">
      <button
        onClick={onBack}
        className="flex items-center text-slate-400 hover:text-white mb-6 font-bold text-sm transition-colors"
      >
        <ArrowLeft className="w-4 h-4 mr-2" /> Back to Dashboard
      </button>

      <div className="bg-slate-900 rounded-xl border border-slate-700 p-8 shadow-2xl">
        <div className="flex items-center justify-between gap-4 mb-6 flex-wrap">
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Settings className="text-slate-400" /> Account Settings
          </h1>
          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold text-red-300 bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 transition-colors disabled:opacity-50"
          >
            <LogOut size={14} /> {signingOut ? 'Signing Out...' : 'Sign Out'}
          </button>
        </div>

        {msg && (
          <div
            className={`p-4 rounded-lg mb-6 border ${
              msg.type === 'success'
                ? 'bg-green-900/20 border-green-500 text-green-400'
                : 'bg-red-900/20 border-red-500 text-red-400'
            }`}
          >
            <div className="flex items-center gap-2 font-bold text-sm">
              {msg.type === 'success' ? <CheckCircle size={16} /> : <AlertTriangle size={16} />}
              <span>{msg.text}</span>
            </div>
          </div>
        )}

        <div className="space-y-6">
          <div>
            <label className="block text-xs font-bold text-slate-500 uppercase mb-2">
              Full Name
            </label>
            <div className="relative">
              <UserIcon className="absolute left-3 top-3 text-slate-500 w-5 h-5" />
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full bg-slate-800 border border-slate-600 rounded-lg py-2.5 pl-10 pr-4 text-white focus:border-blue-500 outline-none"
                placeholder="Captain Name"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="block text-xs font-bold text-slate-500 uppercase">
                Email Address
              </label>
              {emailVerified && (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400">
                  <ShieldCheck size={13} /> Verified
                </span>
              )}
            </div>
            <div className="relative">
              <Mail className="absolute left-3 top-3 text-slate-500 w-5 h-5" />
              <input
                type="email"
                value={clerkUser?.primaryEmailAddress?.emailAddress || user.email}
                readOnly
                className="w-full bg-slate-800/60 border border-slate-700 rounded-lg py-2.5 pl-10 pr-4 text-slate-300 cursor-not-allowed outline-none"
              />
            </div>
          </div>

          <div className="border-t border-slate-700 pt-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-white">
                {hasPassword ? 'Change Password' : 'Set a Password'}
              </h3>
              <button
                type="button"
                onClick={() => setShowPasswords((prev) => !prev)}
                className="flex items-center gap-1 text-xs text-slate-400 hover:text-white transition-colors"
              >
                {showPasswords ? <EyeOff size={14} /> : <Eye size={14} />}
                {showPasswords ? 'Hide' : 'Show'}
              </button>
            </div>
            <div className="space-y-4">
              {hasPassword && (
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-2">
                    Current Password
                  </label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-3 text-slate-500 w-5 h-5" />
                    <input
                      type={showPasswords ? 'text' : 'password'}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      className="w-full bg-slate-800 border border-slate-600 rounded-lg py-2.5 pl-10 pr-4 text-white focus:border-blue-500 outline-none"
                      placeholder="Required only when changing password"
                    />
                  </div>
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-2">
                  New Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-3 top-3 text-slate-500 w-5 h-5" />
                  <input
                    type={showPasswords ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-600 rounded-lg py-2.5 pl-10 pr-4 text-white focus:border-blue-500 outline-none"
                    placeholder="Leave blank to keep current (min. 8 chars)"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-2">
                  Confirm New Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-3 top-3 text-slate-500 w-5 h-5" />
                  <input
                    type={showPasswords ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-600 rounded-lg py-2.5 pl-10 pr-4 text-white focus:border-blue-500 outline-none"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="pt-2">
            <button
              onClick={handleUpdateProfile}
              disabled={loading || !isLoaded}
              className="w-full bg-blue-600 hover:bg-blue-500 text-white font-bold py-3 rounded-lg transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? 'Saving...' : (
                <>
                  <Save size={18} /> Save Changes
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AccountSettings;
