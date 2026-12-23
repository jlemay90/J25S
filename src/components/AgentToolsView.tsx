import React, { useEffect, useRef, useState } from 'react';
import {
  Calculator,
  CheckCircle2,
  Eye,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scale,
  Sparkles,
  Timer,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  CaptureItem,
  CategoryTag,
  DoorDashSettings,
  GemmaRuntimeSettings,
  JokeCard,
  ToolSubTab,
} from '../types';
import { runDecisionCritiqueAgent } from '../lib/gemmaRuntime';

interface AgentToolsViewProps {
  activeTool: ToolSubTab;
  onSelectTool: (tool: ToolSubTab) => void;
  doordashSettings: DoorDashSettings;
  onUpdateDoordashSettings: (next: DoorDashSettings) => void;
  doordashPrefill?: { payout: number; miles: number; minutes: number } | null;
  onConsumeDoordashPrefill: () => void;
  jokeCards: JokeCard[];
  onUpdateJokeCards: (next: JokeCard[]) => void;
  nowCards: CaptureItem[];
  comedyCaptures: CaptureItem[];
  gemmaSettings: GemmaRuntimeSettings;
  onQuickSaveCapture: (item: {
    title: string;
    rawText: string;
    cleanedBullets: string[];
    category: CategoryTag;
    pinnedNow: boolean;
  }) => void;
  onNotify: (msg: string) => void;
}

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
}

export const AgentToolsView: React.FC<AgentToolsViewProps> = ({
  activeTool,
  onSelectTool,
  doordashSettings,
  onUpdateDoordashSettings,
  doordashPrefill,
  onConsumeDoordashPrefill,
  jokeCards,
  onUpdateJokeCards,
  nowCards,
  comedyCaptures,
  gemmaSettings,
  onQuickSaveCapture,
  onNotify,
}) => {
  // ---------------- DoorDash Quick Calc State ----------------
  const [payoutStr, setPayoutStr] = useState('12.50');
  const [milesStr, setMilesStr] = useState('5.2');
  const [minutesStr, setMinutesStr] = useState('22');
  const [showThresholdEditor, setShowThresholdEditor] = useState(false);

  useEffect(() => {
    if (doordashPrefill) {
      setPayoutStr(String(doordashPrefill.payout));
      setMilesStr(String(doordashPrefill.miles));
      setMinutesStr(String(doordashPrefill.minutes));
      onConsumeDoordashPrefill();
    }
  }, [doordashPrefill, onConsumeDoordashPrefill]);

  const payout = Math.max(0, parseFloat(payoutStr) || 0);
  const miles = Math.max(0, parseFloat(milesStr) || 0);
  const minutes = Math.max(0, parseFloat(minutesStr) || 0);

  const dollarsPerMile = miles > 0 ? payout / miles : 0;
  const gasCost = miles * doordashSettings.gasCostPerMile;
  const netPayout = Math.max(0, payout - gasCost);
  const netHourly = minutes > 0 ? (netPayout / minutes) * 60 : 0;
  const meetsMileRule = dollarsPerMile >= doordashSettings.minDollarsPerMile;
  const meetsHourlyRule = netHourly >= doordashSettings.minNetHourly;
  const isKeep = payout > 0 && miles > 0 && minutes > 0 && meetsMileRule && meetsHourlyRule;

  // ---------------- Stand-Up Set Timer State ----------------
  const [durationSec, setDurationSec] = useState(300); // default 5 min
  const [remainingSec, setRemainingSec] = useState(300);
  const [timerRunning, setTimerRunning] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [wakeLockNote, setWakeLockNote] = useState<string | null>(null);
  const [activeJokeId, setActiveJokeId] = useState<string | null>(jokeCards[0]?.id ?? null);
  const [newJokePremise, setNewJokePremise] = useState('');
  const [newJokeBullets, setNewJokeBullets] = useState('');
  const [showAddJoke, setShowAddJoke] = useState(false);

  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);

  const releaseWakeLock = async () => {
    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
      } catch {
        // ignore
      }
      wakeLockRef.current = null;
    }
    setWakeLockActive(false);
  };

  const requestWakeLock = async () => {
    const nav = navigator as unknown as {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
    };
    if (!nav.wakeLock) {
      setWakeLockNote('Wake Lock API unsupported in this browser; keep screen timeout high.');
      return;
    }
    try {
      const sentinel = await nav.wakeLock.request('screen');
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
      setWakeLockNote(null);
    } catch {
      setWakeLockActive(false);
      setWakeLockNote('Wake Lock paused by battery/visibility policy.');
    }
  };

  useEffect(() => {
    if (!timerRunning) {
      void releaseWakeLock();
      return;
    }
    void requestWakeLock();
    const interval = window.setInterval(() => {
      setRemainingSec((prev) => prev - 1);
    }, 1000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && timerRunning) {
        void requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      void releaseWakeLock();
    };
  }, [timerRunning]);

  const applyPreset = (secs: number) => {
    setTimerRunning(false);
    setDurationSec(secs);
    setRemainingSec(secs);
  };

  const lightPhase: 'idle' | 'green' | 'yellow' | 'red' = !timerRunning && remainingSec === durationSec
    ? 'idle'
    : remainingSec <= 15
      ? 'red'
      : remainingSec <= 60
        ? 'yellow'
        : 'green';

  const formatTimer = (sec: number) => {
    const neg = sec < 0;
    const abs = Math.abs(sec);
    const m = Math.floor(abs / 60);
    const s = abs % 60;
    return `${neg ? '-' : ''}${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleAddJokeCard = () => {
    if (!newJokePremise.trim()) return;
    const bullets = newJokeBullets
      .split('\n')
      .map((b) => b.trim())
      .filter(Boolean);
    const card: JokeCard = {
      id: `joke-${Date.now()}`,
      premise: newJokePremise.trim(),
      bullets: bullets.length > 0 ? bullets : [newJokePremise.trim()],
      estSeconds: 60,
    };
    const next = [...jokeCards, card];
    onUpdateJokeCards(next);
    setActiveJokeId(card.id);
    setNewJokePremise('');
    setNewJokeBullets('');
    setShowAddJoke(false);
    onNotify('Added joke card to local setlist.');
  };

  const handleImportComedyCaptures = () => {
    const existingIds = new Set(jokeCards.map((j) => j.captureId).filter(Boolean));
    const additions: JokeCard[] = [];
    for (const cap of comedyCaptures) {
      if (existingIds.has(cap.id)) continue;
      additions.push({
        id: `joke-cap-${cap.id}`,
        premise: cap.title,
        bullets:
          cap.comedyPunchup
            ? [cap.comedyPunchup.setup, ...cap.comedyPunchup.tags]
            : cap.cleanedBullets.length > 0
              ? cap.cleanedBullets
              : [cap.rawText],
        estSeconds: 75,
        captureId: cap.id,
      });
    }
    if (additions.length === 0) {
      onNotify('All #Comedy captures are already in your setlist.');
      return;
    }
    onUpdateJokeCards([...jokeCards, ...additions]);
    onNotify(`Synced ${additions.length} #Comedy capture${additions.length === 1 ? '' : 's'} into setlist.`);
  };

  const handleOptimizeSetOrder = () => {
    if (jokeCards.length < 2) return;
    // Fast opener (shortest punchy bit), meaty middle, callback closer
    const sorted = [...jokeCards].sort((a, b) => a.estSeconds - b.estSeconds);
    const opener = sorted[0];
    const rest = sorted.slice(1);
    const callbackIdx = rest.findIndex((c) =>
      c.bullets.some((b) => b.toLowerCase().includes('callback'))
    );
    let ordered: JokeCard[];
    if (callbackIdx >= 0) {
      const closer = rest[callbackIdx];
      const middle = rest.filter((_, i) => i !== callbackIdx);
      ordered = [opener, ...middle, closer];
    } else {
      ordered = [opener, ...rest.reverse()];
    }
    onUpdateJokeCards(ordered);
    setActiveJokeId(ordered[0].id);
    onNotify('Ordered setlist: tight opener → core middle → callback closer.');
  };

  // ---------------- Decision Check State ----------------
  const [decisionSubject, setDecisionSubject] = useState('');
  const [hasDeadline, setHasDeadline] = useState(false);
  const [isLowCost, setIsLowCost] = useState(true);
  const [isReversible, setIsReversible] = useState(true);
  const [critiqueBusy, setCritiqueBusy] = useState(false);
  const [critiqueText, setCritiqueText] = useState<string | null>(null);

  const decisionScore = Number(hasDeadline) + Number(isLowCost) + Number(isReversible);
  const decisionVerdict =
    decisionScore === 3
      ? { label: 'EXECUTE NOW', tone: 'text-emerald-300 border-emerald-500/40 bg-emerald-500/10' }
      : !isReversible && !isLowCost
        ? { label: 'SKIP / HOLD 48H', tone: 'text-red-300 border-red-500/40 bg-red-500/10' }
        : { label: 'SLEEP ON IT 24H', tone: 'text-amber-300 border-amber-500/40 bg-amber-500/10' };

  const handleRunCritique = async () => {
    if (!decisionSubject.trim() || critiqueBusy) return;
    setCritiqueBusy(true);
    try {
      const res = await runDecisionCritiqueAgent(
        decisionSubject.trim(),
        { deadline: hasDeadline, lowCost: isLowCost, reversible: isReversible },
        nowCards,
        gemmaSettings
      );
      setCritiqueText(res.critique);
    } finally {
      setCritiqueBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Full-Perimeter Club-Light Screen-Edge Cue when Stand-Up Timer is running */}
      {activeTool === 'timer' && lightPhase !== 'idle' && (
        <div
          aria-hidden="true"
          className={`pointer-events-none fixed inset-0 z-40 transition-all duration-300 ${
            lightPhase === 'green'
              ? 'shadow-[inset_0_0_0_5px_#10B981,inset_0_0_28px_rgba(16,185,129,0.28)]'
              : lightPhase === 'yellow'
                ? 'shadow-[inset_0_0_0_6px_#F59E0B,inset_0_0_36px_rgba(245,158,11,0.35)]'
                : 'animate-pulse shadow-[inset_0_0_0_8px_#EF4444,inset_0_0_48px_rgba(239,68,68,0.45)]'
          }`}
        />
      )}

      {/* Sub-tool Segmented Switcher */}
      <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-[#242C37] bg-[#14181E] p-1">
        <button
          type="button"
          onClick={() => onSelectTool('doordash')}
          className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTool === 'doordash'
              ? 'bg-sky-500 text-slate-950'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Calculator className="h-3.5 w-3.5 shrink-0" />
          <span>DoorDash</span>
        </button>
        <button
          type="button"
          onClick={() => onSelectTool('timer')}
          className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTool === 'timer'
              ? 'bg-sky-500 text-slate-950'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Timer className="h-3.5 w-3.5 shrink-0" />
          <span>Set Timer</span>
        </button>
        <button
          type="button"
          onClick={() => onSelectTool('decision')}
          className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTool === 'decision'
              ? 'bg-sky-500 text-slate-950'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Scale className="h-3.5 w-3.5 shrink-0" />
          <span>Decision</span>
        </button>
      </div>

      {/* ================= 1. DOORDASH QUICK CALC ================= */}
      {activeTool === 'doordash' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <section className="space-y-4 rounded-2xl border border-[#242C37] bg-[#14181E] p-4 lg:col-span-6">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-slate-100">DoorDash Quick Calc</h2>
                <p className="font-mono text-xs text-slate-400">
                  Target: ≥${doordashSettings.minDollarsPerMile.toFixed(2)}/mi · ≥$
                  {doordashSettings.minNetHourly.toFixed(0)}/hr net
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowThresholdEditor((v) => !v)}
                className="min-h-[38px] rounded-lg border border-[#242C37] bg-[#1B2129] px-3 text-xs font-medium text-sky-300 hover:border-sky-500/50"
              >
                {showThresholdEditor ? 'Done' : 'Edit Targets'}
              </button>
            </div>

            {showThresholdEditor && (
              <div className="grid grid-cols-3 gap-2 rounded-xl border border-sky-500/30 bg-[#0B0D10] p-3">
                <div>
                  <label className="block text-[11px] text-slate-400">Min $/mi</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={doordashSettings.minDollarsPerMile}
                    onChange={(e) =>
                      onUpdateDoordashSettings({
                        ...doordashSettings,
                        minDollarsPerMile: Math.max(0, parseFloat(e.target.value) || 0),
                      })
                    }
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-[#242C37] bg-[#14181E] px-2 font-mono text-sm text-slate-100 tabular-nums focus:border-sky-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400">Min $/hr net</label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={doordashSettings.minNetHourly}
                    onChange={(e) =>
                      onUpdateDoordashSettings({
                        ...doordashSettings,
                        minNetHourly: Math.max(0, parseFloat(e.target.value) || 0),
                      })
                    }
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-[#242C37] bg-[#14181E] px-2 font-mono text-sm text-slate-100 tabular-nums focus:border-sky-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400">Gas $/mi</label>
                  <input
                    type="number"
                    step="0.02"
                    min="0"
                    value={doordashSettings.gasCostPerMile}
                    onChange={(e) =>
                      onUpdateDoordashSettings({
                        ...doordashSettings,
                        gasCostPerMile: Math.max(0, parseFloat(e.target.value) || 0),
                      })
                    }
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-[#242C37] bg-[#14181E] px-2 font-mono text-sm text-slate-100 tabular-nums focus:border-sky-500 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label htmlFor="dd-payout" className="block text-xs font-medium text-slate-400">
                  Offer ($)
                </label>
                <input
                  id="dd-payout"
                  type="number"
                  inputMode="decimal"
                  step="0.25"
                  value={payoutStr}
                  onChange={(e) => setPayoutStr(e.target.value)}
                  className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-3 font-mono text-lg font-bold text-slate-100 tabular-nums focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="dd-miles" className="block text-xs font-medium text-slate-400">
                  Miles
                </label>
                <input
                  id="dd-miles"
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  value={milesStr}
                  onChange={(e) => setMilesStr(e.target.value)}
                  className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-3 font-mono text-lg font-bold text-slate-100 tabular-nums focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="dd-mins" className="block text-xs font-medium text-slate-400">
                  Est. Min
                </label>
                <input
                  id="dd-mins"
                  type="number"
                  inputMode="numeric"
                  step="1"
                  value={minutesStr}
                  onChange={(e) => setMinutesStr(e.target.value)}
                  className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-3 font-mono text-lg font-bold text-slate-100 tabular-nums focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Quick Tap Presets */}
            <div className="flex flex-wrap gap-2">
              {[
                { label: '$8.50 / 3.1mi / 16m', p: '8.50', m: '3.1', t: '16' },
                { label: '$14.00 / 6.0mi / 24m', p: '14.00', m: '6.0', t: '24' },
                { label: '$6.25 / 7.8mi / 28m', p: '6.25', m: '7.8', t: '28' },
              ].map((ex) => (
                <button
                  key={ex.label}
                  type="button"
                  onClick={() => {
                    setPayoutStr(ex.p);
                    setMilesStr(ex.m);
                    setMinutesStr(ex.t);
                  }}
                  className="min-h-[36px] rounded-lg border border-[#242C37] bg-[#0B0D10] px-2.5 font-mono text-[11px] text-slate-400 hover:border-slate-500 hover:text-slate-200"
                >
                  {ex.label}
                </button>
              ))}
            </div>
          </section>

          {/* Verdict & Breakdown */}
          <section className="flex flex-col justify-between space-y-4 rounded-2xl border border-[#242C37] bg-[#14181E] p-4 lg:col-span-6">
            <div
              className={`flex items-center justify-between gap-3 rounded-xl border p-4 ${
                isKeep
                  ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-200'
                  : 'border-red-500/45 bg-red-500/12 text-red-200'
              }`}
            >
              <div className="flex items-center gap-3">
                {isKeep ? (
                  <CheckCircle2 className="h-7 w-7 shrink-0 text-emerald-400" />
                ) : (
                  <XCircle className="h-7 w-7 shrink-0 text-red-400" />
                )}
                <div>
                  <p className="text-xl font-bold tracking-tight">
                    {isKeep ? 'KEEP OFFER' : 'SKIP OFFER'}
                  </p>
                  <p className="text-xs opacity-90">
                    {isKeep
                      ? 'Clears both $/mile and net hourly targets.'
                      : !meetsMileRule && !meetsHourlyRule
                        ? 'Misses both $/mile and net hourly minimums.'
                        : !meetsMileRule
                          ? `Below $${doordashSettings.minDollarsPerMile.toFixed(2)}/mi minimum.`
                          : `Below $${doordashSettings.minNetHourly.toFixed(0)}/hr net target.`}
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-[#242C37] bg-[#0B0D10] p-3">
                <p className="text-xs text-slate-400">Gross $/Mile</p>
                <p
                  className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                    meetsMileRule ? 'text-emerald-300' : 'text-red-300'
                  }`}
                >
                  ${dollarsPerMile.toFixed(2)}
                </p>
              </div>
              <div className="rounded-xl border border-[#242C37] bg-[#0B0D10] p-3">
                <p className="text-xs text-slate-400">Net Hourly (after gas)</p>
                <p
                  className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                    meetsHourlyRule ? 'text-emerald-300' : 'text-red-300'
                  }`}
                >
                  ${netHourly.toFixed(2)}/h
                </p>
              </div>
              <div className="rounded-xl border border-[#242C37] bg-[#0B0D10] p-3">
                <p className="text-xs text-slate-400">Est. Gas Cost</p>
                <p className="mt-1 font-mono text-base font-semibold text-slate-200 tabular-nums">
                  -${gasCost.toFixed(2)}
                </p>
              </div>
              <div className="rounded-xl border border-[#242C37] bg-[#0B0D10] p-3">
                <p className="text-xs text-slate-400">Net Payout</p>
                <p className="mt-1 font-mono text-base font-semibold text-slate-200 tabular-nums">
                  ${netPayout.toFixed(2)}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                onQuickSaveCapture({
                  title: `${isKeep ? 'KEEP' : 'SKIP'} $${payout.toFixed(2)} (${miles.toFixed(1)} mi · ${minutes}m)`,
                  rawText: `DoorDash offer $${payout.toFixed(2)} for ${miles.toFixed(1)} miles in ${minutes} min.`,
                  cleanedBullets: [
                    `Verdict: ${isKeep ? 'KEEP' : 'SKIP'} ($${dollarsPerMile.toFixed(2)}/mi · $${netHourly.toFixed(2)}/hr net)`,
                    `Net after $${gasCost.toFixed(2)} gas: $${netPayout.toFixed(2)}`,
                  ],
                  category: 'DoorDash',
                  pinnedNow: false,
                });
              }}
              className="min-h-[46px] w-full rounded-xl border border-[#242C37] bg-[#1B2129] px-4 text-sm font-semibold text-slate-100 transition-colors hover:border-sky-500/50 active:scale-[0.98]"
            >
              Log Evaluation to #DoorDash
            </button>
          </section>
        </div>
      )}

      {/* ================= 2. STAND-UP SET TIMER ================= */}
      {activeTool === 'timer' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <section className="space-y-4 rounded-2xl border border-[#242C37] bg-[#14181E] p-4 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-100">Stand-Up Set Timer</h2>
              <span className="inline-flex items-center gap-1.5 font-mono text-xs text-slate-400">
                <Eye className={`h-3.5 w-3.5 ${wakeLockActive ? 'text-emerald-400' : 'text-slate-500'}`} />
                {wakeLockActive ? 'Wake Lock ON' : 'Wake Lock Ready'}
              </span>
            </div>

            {wakeLockNote && <p className="text-xs text-amber-300">{wakeLockNote}</p>}

            {/* Big Club-Light Countdown Face */}
            <div
              className={`rounded-2xl border p-6 text-center transition-colors ${
                lightPhase === 'green'
                  ? 'border-emerald-500/60 bg-emerald-500/10'
                  : lightPhase === 'yellow'
                    ? 'border-amber-500/60 bg-amber-500/10'
                    : lightPhase === 'red'
                      ? 'border-red-500/70 bg-red-500/15'
                      : 'border-[#242C37] bg-[#0B0D10]'
              }`}
            >
              <p
                className={`font-mono text-6xl font-bold tracking-tight tabular-nums ${
                  lightPhase === 'green'
                    ? 'text-emerald-300'
                    : lightPhase === 'yellow'
                      ? 'text-amber-300'
                      : lightPhase === 'red'
                        ? 'text-red-300'
                        : 'text-slate-100'
                }`}
              >
                {formatTimer(remainingSec)}
              </p>
              <p className="mt-2 font-mono text-xs font-semibold uppercase tracking-wider text-slate-300">
                {lightPhase === 'idle'
                  ? 'READY — TAP START FOR CLUB LIGHT'
                  : lightPhase === 'green'
                    ? 'GREEN LIGHT — CRUISING'
                    : lightPhase === 'yellow'
                      ? 'YELLOW LIGHT — 1 MINUTE WARNING'
                      : remainingSec <= 0
                        ? 'RED LIGHT — OVERTIME / WRAP NOW'
                        : 'RED LIGHT — FINAL 15 SECONDS'}
              </p>
            </div>

            {/* Presets */}
            <div className="grid grid-cols-4 gap-2">
              {[
                { label: '3 min', sec: 180 },
                { label: '5 min', sec: 300 },
                { label: '7 min', sec: 420 },
                { label: '10 min', sec: 600 },
              ].map((p) => (
                <button
                  key={p.sec}
                  type="button"
                  onClick={() => applyPreset(p.sec)}
                  className={`min-h-[42px] rounded-xl border font-mono text-xs font-semibold transition-colors ${
                    durationSec === p.sec
                      ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                      : 'border-[#242C37] bg-[#0B0D10] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Start / Pause / Reset */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setTimerRunning((r) => !r)}
                className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-colors active:scale-[0.98] ${
                  timerRunning
                    ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                    : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                }`}
              >
                {timerRunning ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                {timerRunning ? 'Pause' : 'Start Set'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setTimerRunning(false);
                  setRemainingSec(durationSec);
                }}
                className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#242C37] bg-[#1B2129] text-sm font-semibold text-slate-200 hover:border-slate-500"
              >
                <RotateCcw className="h-4 w-4" />
                Reset
              </button>
            </div>
          </section>

          {/* Local Joke-Bullet Cards */}
          <section className="space-y-3 rounded-2xl border border-[#242C37] bg-[#14181E] p-4 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">Stage Joke-Bullet Cards</h3>
                <p className="font-mono text-xs text-slate-400 tabular-nums">
                  {jokeCards.length} bits · ~
                  {Math.round(jokeCards.reduce((a, b) => a + b.estSeconds, 0) / 60)} min total
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={handleOptimizeSetOrder}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 text-xs font-medium text-sky-300 hover:bg-sky-500/20"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Set Order
                </button>
                <button
                  type="button"
                  onClick={handleImportComedyCaptures}
                  className="min-h-[36px] rounded-lg border border-[#242C37] bg-[#1B2129] px-2.5 text-xs font-medium text-slate-200 hover:border-slate-500"
                >
                  Sync #Comedy
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddJoke((v) => !v)}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-sky-500 px-2.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Bit
                </button>
              </div>
            </div>

            {showAddJoke && (
              <div className="space-y-2 rounded-xl border border-sky-500/35 bg-[#0B0D10] p-3">
                <input
                  type="text"
                  value={newJokePremise}
                  onChange={(e) => setNewJokePremise(e.target.value)}
                  placeholder="Bit title / Premise..."
                  className="min-h-[42px] w-full rounded-lg border border-[#242C37] bg-[#14181E] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
                />
                <textarea
                  value={newJokeBullets}
                  onChange={(e) => setNewJokeBullets(e.target.value)}
                  rows={3}
                  placeholder="One bullet per line (setup, tag, callback)..."
                  className="w-full rounded-lg border border-[#242C37] bg-[#14181E] p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddJokeCard}
                  className="min-h-[42px] w-full rounded-lg bg-emerald-500 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                >
                  Save Joke Card
                </button>
              </div>
            )}

            <div className="space-y-2">
              {jokeCards.map((card, idx) => {
                const isSelected = activeJokeId === card.id;
                return (
                  <div
                    key={card.id}
                    onClick={() => setActiveJokeId(card.id)}
                    className={`cursor-pointer rounded-xl border p-3.5 transition-colors ${
                      isSelected
                        ? 'border-sky-400/70 bg-[#1B2129]'
                        : 'border-[#242C37] bg-[#0B0D10] hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-100">
                        <span className="mr-2 font-mono text-xs text-sky-400">0{idx + 1}.</span>
                        {card.premise}
                      </p>
                      <button
                        type="button"
                        aria-label="Delete joke card"
                        onClick={(e) => {
                          e.stopPropagation();
                          onUpdateJokeCards(jokeCards.filter((j) => j.id !== card.id));
                        }}
                        className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-lg text-slate-500 hover:bg-red-500/15 hover:text-red-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <ul className="mt-2 space-y-1 text-sm text-slate-300">
                      {card.bullets.map((b, bi) => (
                        <li key={bi} className="flex gap-2">
                          <span className="text-slate-500">•</span>
                          <span>{b}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* ================= 3. DECISION CHECK (3-Q FRICTION) ================= */}
      {activeTool === 'decision' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <section className="space-y-4 rounded-2xl border border-[#242C37] bg-[#14181E] p-4 lg:col-span-7">
            <div>
              <h2 className="text-base font-semibold text-slate-100">3-Question Decision Check</h2>
              <p className="text-xs text-slate-400">
                Fast friction gate before an impulse purchase or new side project.
              </p>
            </div>

            <div>
              <label htmlFor="decision-subject" className="mb-1.5 block text-xs font-medium text-slate-400">
                What are you considering buying or starting?
              </label>
              <input
                id="decision-subject"
                type="text"
                value={decisionSubject}
                onChange={(e) => {
                  setDecisionSubject(e.target.value);
                  setCritiqueText(null);
                }}
                placeholder="e.g. New USB-C clip-on mic or weekend app side-project..."
                className="min-h-[46px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="space-y-2.5">
              {[
                {
                  q: '1. Real Deadline?',
                  sub: 'Does waiting 48 hours actually cost you anything?',
                  val: hasDeadline,
                  set: setHasDeadline,
                },
                {
                  q: '2. Low Cash & Energy Cost?',
                  sub: 'Will this leave your budget and current NOW week untouched?',
                  val: isLowCost,
                  set: setIsLowCost,
                },
                {
                  q: '3. Easily Reversible?',
                  sub: 'Can you undo or return it cleanly without friction?',
                  val: isReversible,
                  set: setIsReversible,
                },
              ].map((item) => (
                <div
                  key={item.q}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#242C37] bg-[#0B0D10] p-3.5"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-100">{item.q}</p>
                    <p className="text-xs text-slate-400">{item.sub}</p>
                  </div>
                  <div className="flex shrink-0 rounded-lg border border-[#242C37] bg-[#14181E] p-0.5">
                    <button
                      type="button"
                      onClick={() => item.set(true)}
                      className={`min-h-[36px] min-w-[46px] rounded-md text-xs font-semibold transition-colors ${
                        item.val ? 'bg-emerald-500 text-slate-950' : 'text-slate-400'
                      }`}
                    >
                      Yes
                    </button>
                    <button
                      type="button"
                      onClick={() => item.set(false)}
                      className={`min-h-[36px] min-w-[46px] rounded-md text-xs font-semibold transition-colors ${
                        !item.val ? 'bg-red-500 text-white' : 'text-slate-400'
                      }`}
                    >
                      No
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="flex flex-col justify-between space-y-4 rounded-2xl border border-[#242C37] bg-[#14181E] p-4 lg:col-span-5">
            <div className="space-y-3">
              <div className={`rounded-xl border p-4 ${decisionVerdict.tone}`}>
                <p className="font-mono text-xs uppercase opacity-80">
                  Friction Score {decisionScore}/3
                </p>
                <p className="mt-1 text-xl font-bold">{decisionVerdict.label}</p>
              </div>

              <button
                type="button"
                disabled={!decisionSubject.trim() || critiqueBusy}
                onClick={handleRunCritique}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/15 px-4 text-sm font-semibold text-sky-200 transition-colors hover:bg-sky-500/25 disabled:opacity-40"
              >
                <Sparkles className={`h-4 w-4 ${critiqueBusy ? 'animate-spin' : ''}`} />
                {critiqueBusy ? 'Evaluating vs NOW...' : 'Run Gemma Reality Check'}
              </button>

              {critiqueText && (
                <div className="rounded-xl border border-[#242C37] bg-[#0B0D10] p-3.5 text-sm leading-relaxed text-slate-200">
                  {critiqueText}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                disabled={!decisionSubject.trim()}
                onClick={() => {
                  onQuickSaveCapture({
                    title: `Decision (${decisionVerdict.label}): ${decisionSubject.trim()}`,
                    rawText: decisionSubject.trim(),
                    cleanedBullets: [
                      `Deadline: ${hasDeadline ? 'Yes' : 'No'} · Low Cost: ${isLowCost ? 'Yes' : 'No'} · Reversible: ${isReversible ? 'Yes' : 'No'}`,
                      ...(critiqueText ? [critiqueText] : []),
                    ],
                    category: 'Idea',
                    pinnedNow: false,
                  });
                  setDecisionSubject('');
                  setCritiqueText(null);
                }}
                className="min-h-[44px] rounded-xl border border-[#242C37] bg-[#1B2129] px-3 text-xs font-semibold text-slate-200 hover:border-slate-500 disabled:opacity-40"
              >
                Park in #Idea
              </button>
              <button
                type="button"
                disabled={!decisionSubject.trim()}
                onClick={() => {
                  onQuickSaveCapture({
                    title: decisionSubject.trim(),
                    rawText: decisionSubject.trim(),
                    cleanedBullets: [
                      `Passed 3-Q check (${decisionScore}/3 — ${decisionVerdict.label})`,
                      ...(critiqueText ? [critiqueText] : []),
                    ],
                    category: 'Now',
                    pinnedNow: true,
                  });
                  setDecisionSubject('');
                  setCritiqueText(null);
                }}
                className="min-h-[44px] rounded-xl bg-emerald-500 px-3 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
              >
                Commit to NOW
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
