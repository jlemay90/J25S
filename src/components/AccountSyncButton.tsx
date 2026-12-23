import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import { LogIn, LogOut, RefreshCw, UserCheck, X } from 'lucide-react';
import { logOut, signInWithGoogle } from '../lib/firebase';

interface AccountSyncButtonProps {
  user: User | null;
  syncing: boolean;
  onManualSync: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export const AccountSyncButton: React.FC<AccountSyncButtonProps> = ({
  user,
  syncing,
  onManualSync,
  onNotify,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);

  const handleSignIn = async () => {
    if (authBusy) return;
    setAuthBusy(true);
    try {
      await signInWithGoogle();
      onNotify('Signed in — syncing captures across your devices.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled';
      if (!msg.toLowerCase().includes('popup-closed')) {
        onNotify('Google Sign-In could not complete. Local offline storage remains active.');
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    await logOut();
    setMenuOpen(false);
    onNotify('Signed out — continuing in local offline mode.');
  };

  if (!user) {
    return (
      <button
        type="button"
        onClick={() => void handleSignIn()}
        disabled={authBusy}
        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#242C37] bg-[#14181E] px-2.5 text-xs font-semibold text-slate-200 transition-colors hover:border-sky-500/50 whitespace-nowrap shrink-0 disabled:opacity-50"
      >
        <LogIn className="h-3.5 w-3.5 text-sky-400" />
        <span>Sign In</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setMenuOpen(true)}
        aria-label="Account sync options"
        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-2.5 text-xs font-semibold text-sky-200 transition-colors hover:bg-sky-500/20 whitespace-nowrap shrink-0"
      >
        <UserCheck className="h-3.5 w-3.5 text-sky-400" />
        <span className="max-w-[76px] truncate">
          {user.displayName?.split(' ')[0] || 'Account'}
        </span>
      </button>

      {menuOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4">
          <div className="w-full max-w-sm rounded-t-3xl border border-[#242C37] bg-[#14181E] p-5 shadow-2xl sm:rounded-2xl">
            <div className="flex items-center justify-between border-b border-[#242C37] pb-3">
              <div className="min-w-0">
                <h3 className="truncate text-base font-semibold text-slate-100">
                  {user.displayName || 'Signed-In Account'}
                </h3>
                <p className="truncate font-mono text-xs text-slate-400">{user.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label="Close account menu"
                className="flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-[#1B2129] hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5">
              <button
                type="button"
                disabled={syncing}
                onClick={async () => {
                  await onManualSync();
                  setMenuOpen(false);
                }}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 text-sm font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
                {syncing ? 'Syncing...' : 'Sync Now'}
              </button>

              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#242C37] bg-[#1B2129] px-4 text-sm font-semibold text-slate-200 hover:border-slate-500"
              >
                <LogOut className="h-4 w-4 text-slate-400" />
                Sign Out (Stay Local Only)
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
