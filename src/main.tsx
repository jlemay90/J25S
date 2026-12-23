import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Clean up any older dev-sw registrations and register clean NetworkFirst /sw.js
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void (async () => {
      try {
        const registrations = await navigator.serviceWorker.getRegistrations();
        for (const reg of registrations) {
          const scriptUrl = reg.active?.scriptURL || reg.installing?.scriptURL || reg.waiting?.scriptURL || '';
          if (scriptUrl.includes('dev-sw.js')) {
            await reg.unregister();
          }
        }
        await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      } catch {
        // Offline / iframe sandbox restricts SW registration; app still runs 100% locally via IndexedDB
      }
    })();
  });
}

interface BoundaryState {
  error: Error | null;
}

class MobileErrorBoundary extends React.Component<{ children: React.ReactNode }, BoundaryState> {
  public state: BoundaryState = { error: null };

  public static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  public render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#0B0D10] p-6 text-center text-slate-100">
          <h1 className="font-blackletter text-3xl">J Phone Agent</h1>
          <p className="mt-3 max-w-sm text-sm text-slate-300">
            Recovered from a local startup error: {this.state.error.message}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 min-h-[44px] rounded-xl bg-sky-500 px-5 text-sm font-semibold text-slate-950"
          >
            Reload App
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <MobileErrorBoundary>
    <App />
  </MobileErrorBoundary>
);
