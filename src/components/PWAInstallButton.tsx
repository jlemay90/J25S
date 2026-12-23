import React, { useState } from 'react';
import { Check, Copy, Download, RefreshCw, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWA';
import { copyTextToClipboard } from '../lib/format';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showPhoneModal, setShowPhoneModal] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [cacheCleared, setCacheCleared] = useState(false);

  if (isInstalled) return null;

  const currentUrl = typeof window !== 'undefined' ? window.location.origin + window.location.pathname : '';
  const inIframe = typeof window !== 'undefined' && window.self !== window.top;

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) return;
    }
    setShowPhoneModal(true);
  };

  const handleCopyUrl = async () => {
    const ok = await copyTextToClipboard(currentUrl);
    if (ok) {
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    }
  };

  const handleResetSwCache = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      setCacheCleared(true);
      setTimeout(() => window.location.reload(), 500);
    } catch {
      window.location.reload();
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        aria-label="Install app on phone"
        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-sky-500 px-2.5 sm:px-3 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 active:scale-[0.98] whitespace-nowrap shrink-0"
      >
        <Download className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Install</span>
      </button>

      {showPhoneModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4">
          <div className="w-full max-w-md rounded-t-3xl border border-[#242C37] bg-[#14181E] p-5 shadow-2xl sm:rounded-2xl">
            <div className="flex items-center justify-between border-b border-[#242C37] pb-3">
              <div className="flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-sky-400" />
                <h3 className="text-base font-semibold text-slate-100">
                  Open &amp; Install on Phone
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPhoneModal(false)}
                aria-label="Close phone install guide"
                className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl text-slate-400 hover:bg-[#1B2129] hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3.5 space-y-3 text-xs leading-relaxed text-slate-300">
              {inIframe && (
                <div className="rounded-xl border border-sky-500/35 bg-sky-500/10 p-3 text-sky-100">
                  <p className="font-semibold">Viewing inside AI Studio Editor</p>
                  <p className="mt-1 text-sky-200/85">
                    AI Studio hides the preview pane in mobile view unless you open the standalone
                    app URL directly in a new Android Chrome tab (or Publish / Share the app).
                  </p>
                </div>
              )}

              <div>
                <p className="mb-1.5 font-medium text-slate-200">1. Direct Standalone App URL</p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={currentUrl}
                    className="min-h-[40px] min-w-0 flex-1 rounded-xl border border-[#242C37] bg-[#0B0D10] px-3 font-mono text-[11px] text-sky-300 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyUrl()}
                    className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-sky-500 px-3 text-xs font-semibold text-slate-950 hover:bg-sky-400"
                  >
                    {copiedUrl ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedUrl ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              {isIOS ? (
                <div className="rounded-xl border border-[#242C37] bg-[#0B0D10] p-3">
                  <p className="font-semibold text-slate-100">2. Add to Home Screen (iOS Safari)</p>
                  <p className="mt-1 text-slate-400">
                    Open the URL above in Safari → tap <strong>Share</strong> → tap{' '}
                    <strong>Add to Home Screen</strong>.
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-[#242C37] bg-[#0B0D10] p-3">
                  <p className="font-semibold text-slate-100">
                    2. Install on Galaxy S25 Ultra (Android Chrome)
                  </p>
                  <p className="mt-1 text-slate-400">
                    Paste the URL above into a regular Android Chrome tab (turn off{' '}
                    <em>Desktop site</em>) → tap Chrome&apos;s <strong>⋮</strong> menu → tap{' '}
                    <strong>Add to Home screen</strong> → <strong>Install</strong>.
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={() => void handleResetSwCache()}
                className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#242C37] bg-[#1B2129] px-3 text-xs font-medium text-slate-300 hover:border-slate-500"
              >
                <RefreshCw className="h-3.5 w-3.5 text-amber-400" />
                {cacheCleared ? 'Reloading...' : 'Refresh Offline Service Worker Cache'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
