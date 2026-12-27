import React, { useRef, useState } from 'react';
import {
  Archive,
  Check,
  Clock,
  Cpu,
  Database,
  Download,
  Mic,
  PinOff,
  Plug,
  Send,
  Share2,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  AgentCommandResult,
  AgentSuggestedAction,
  CaptureItem,
  ConnectSubTab,
  ItemStatus,
  PortableBackendsConfig,
} from '../types';
import { GemmaRuntimeStatus } from '../lib/gemmaRuntime';
import { copyTextToClipboard, formatTimestamp } from '../lib/format';

interface HubViewProps {
  captures: CaptureItem[];
  backendsConfig: PortableBackendsConfig;
  gemmaStatus: GemmaRuntimeStatus;
  lastBackupAt: string | null;
  homeModeBanner: boolean;
  activeSkillCount: number;
  connectedConnectorCount: number;
  onDismissHomeMode: () => void;
  onUpdateStatus: (id: string, status: ItemStatus) => void;
  onTogglePin: (id: string) => void;
  onOpenBackendDrawer: () => void;
  onOpenGemmaDrawer: () => void;
  onOpenHistory: () => void;
  onOpenCapture: () => void;
  onOpenTalk: (startVoice?: boolean) => void;
  onOpenConnect: (subTab: ConnectSubTab) => void;
  onExportBackup: () => void;
  onImportSnapshotText: (raw: string) => void;
  onAskAgent: (query: string) => Promise<AgentCommandResult>;
  onExecuteAgentAction: (action: AgentSuggestedAction) => void;
  onNotify: (msg: string) => void;
}

export const HubView: React.FC<HubViewProps> = ({
  captures,
  backendsConfig,
  gemmaStatus,
  lastBackupAt,
  homeModeBanner,
  activeSkillCount,
  connectedConnectorCount,
  onDismissHomeMode,
  onUpdateStatus,
  onTogglePin,
  onOpenBackendDrawer,
  onOpenGemmaDrawer,
  onOpenHistory,
  onOpenCapture,
  onOpenTalk,
  onOpenConnect,
  onExportBackup,
  onImportSnapshotText,
  onAskAgent,
  onExecuteAgentAction,
  onNotify,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [agentQuery, setAgentQuery] = useState('');
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentResult, setAgentResult] = useState<AgentCommandResult | null>(null);
  const [showPasteImport, setShowPasteImport] = useState(false);
  const [pasteJson, setPasteJson] = useState('');

  const activeItems = captures.filter((c) => !c.deletedAt);
  const trashCount = captures.filter((c) => Boolean(c.deletedAt)).length;

  const openCount = activeItems.filter((c) => c.status === 'open').length;
  const waitingCount = activeItems.filter((c) => c.status === 'waiting').length;
  const doneCount = activeItems.filter((c) => c.status === 'done').length;

  // Top 3 active NOW focus cards (pinned first, non-done first)
  const pinnedNowCards = activeItems
    .filter((c) => c.pinnedNow && c.status !== 'done')
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    .slice(0, 3);

  const primaryBackend =
    backendsConfig.backends[backendsConfig.primary_writer]?.label ?? backendsConfig.primary_writer;

  const handleRunQuery = async (customQuery?: string) => {
    const q = (customQuery ?? agentQuery).trim();
    if (!q || agentBusy) return;
    setAgentBusy(true);
    try {
      const res = await onAskAgent(q);
      setAgentResult(res);
      if (!customQuery) setAgentQuery('');
    } finally {
      setAgentBusy(false);
    }
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportSnapshotText(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleShareToGallery = async (prompt: string) => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'J Phone Agent → Gemma Edge Prompt',
          text: prompt,
        });
        onNotify('Sent Gemma prompt to Android Share sheet (choose AI Edge Gallery).');
        return;
      } catch {
        // User cancelled or share failed; fall through to clipboard
      }
    }
    const ok = await copyTextToClipboard(prompt);
    onNotify(ok ? 'Copied Gemma <start_of_turn> prompt for AI Edge Gallery.' : 'Copy failed.');
  };

  const isEdgeActive =
    gemmaStatus.activeProvider === 'gemma-edge-gpu' ||
    gemmaStatus.activeProvider === 'gemma-loopback' ||
    gemmaStatus.activeProvider === 'chrome-ai';

  return (
    <div className="space-y-4">
      {homeModeBanner && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-3 text-sm text-sky-100">
          <div>
            <p className="font-medium">Arriving Home Trigger Active</p>
            <p className="text-xs text-sky-200/80">
              Review your NOW cards or export a fresh J Command OS snapshot.
            </p>
          </div>
          <button
            type="button"
            onClick={onDismissHomeMode}
            className="min-h-[36px] shrink-0 rounded-lg border border-sky-400/30 px-3 text-xs font-medium text-sky-100 hover:bg-sky-500/20"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Direct Launch: Talk to Phone/Cloud Agent + Connectors & Skills */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => onOpenTalk(true)}
          className="flex min-h-[58px] w-full items-center justify-between gap-3 rounded-xl border border-sky-500/35 bg-sky-500/10 px-3.5 py-2.5 text-left transition-colors hover:border-sky-400 hover:bg-sky-500/15 active:scale-[0.99]"
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500 text-slate-950">
              <Mic className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-100">Speak to Phone &amp; Cloud Agent</p>
              <p className="truncate text-xs text-sky-200/80">
                Hands-free voice chat · Switch Phone, Cloud, or Both
              </p>
            </div>
          </div>
          <span className="shrink-0 font-mono text-[11px] font-semibold text-sky-300">Talk</span>
        </button>

        <button
          type="button"
          onClick={() => onOpenConnect('connectors')}
          className="flex min-h-[58px] w-full items-center justify-between gap-3 rounded-xl border border-[#242C37] bg-[#14181E] px-3.5 py-2.5 text-left transition-colors hover:border-emerald-500/45 active:scale-[0.99]"
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#242C37] bg-[#1B2129] text-emerald-400">
              <Plug className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-100">Connectors &amp; Skills</p>
              <p className="truncate font-mono text-xs text-slate-400 tabular-nums">
                {connectedConnectorCount} connected · {activeSkillCount} skills active
              </p>
            </div>
          </div>
          <span className="shrink-0 font-mono text-[11px] text-emerald-300">Manage</span>
        </button>
      </div>

      {/* Runtime & Backend Control Row (compact, tappable drawers) */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <button
          type="button"
          onClick={onOpenBackendDrawer}
          className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl border border-[#242C37] bg-[#14181E] px-3.5 py-2.5 text-left transition-colors hover:border-slate-600 active:scale-[0.99]"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <Database className="h-4 w-4 shrink-0 text-sky-400" />
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-slate-400">Active Backend (primary_writer)</p>
              <p className="truncate text-sm font-semibold text-slate-100">{primaryBackend}</p>
            </div>
          </div>
          <span className="shrink-0 font-mono text-[11px] text-sky-400">Config</span>
        </button>

        <button
          type="button"
          onClick={onOpenGemmaDrawer}
          className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl border border-[#242C37] bg-[#14181E] px-3.5 py-2.5 text-left transition-colors hover:border-slate-600 active:scale-[0.99]"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <Cpu className={`h-4 w-4 shrink-0 ${isEdgeActive ? 'text-emerald-400' : 'text-amber-400'}`} />
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-slate-400">On-Phone Gemma / AI Edge</p>
              <p
                className={`truncate text-sm font-semibold ${
                  isEdgeActive ? 'text-emerald-300' : 'text-amber-200'
                }`}
              >
                {gemmaStatus.badgeText}
              </p>
            </div>
          </div>
          <span className="shrink-0 font-mono text-[11px] text-slate-400">Engine</span>
        </button>
      </div>

      {/* Main Responsive Grid: Left = NOW + Agent Bar, Right = Counts + Snapshots + History */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          {/* Ask Local Gemma Agent Bar */}
          <section className="rounded-2xl border border-[#242C37] bg-[#14181E] p-4">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100">Ask On-Phone Gemma Agent</h2>
              <button
                type="button"
                onClick={() => handleRunQuery('Triage my NOW list and open tasks')}
                disabled={agentBusy}
                className="min-h-[34px] shrink-0 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 text-xs font-medium text-sky-300 transition-colors hover:bg-sky-500/20 disabled:opacity-50"
              >
                Triage NOW
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleRunQuery();
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={agentQuery}
                onChange={(e) => setAgentQuery(e.target.value)}
                placeholder='e.g. "Check $14 for 5.5 mi 18 min" or "Capture idea..."'
                className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-[#242C37] bg-[#0B0D10] px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={agentBusy || !agentQuery.trim()}
                aria-label="Send to Gemma Agent"
                className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl bg-sky-500 px-3.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-400 active:scale-[0.98] disabled:opacity-40"
              >
                {agentBusy ? <Sparkles className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </button>
            </form>

            {agentResult && (
              <div className="mt-3 space-y-2.5 border-t border-[#242C37] pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                  <span>
                    {agentResult.providerLabel} ·{' '}
                    <span className="font-mono tabular-nums">{agentResult.latencyMs}ms</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleShareToGallery(agentResult.gemmaTurnPrompt)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    Send to AI Edge Gallery
                  </button>
                </div>
                <p className="whitespace-pre-line text-sm leading-relaxed text-slate-200">
                  {agentResult.reply}
                </p>
                {agentResult.suggestedActions.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {agentResult.suggestedActions.map((act, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => onExecuteAgentAction(act)}
                        className="min-h-[38px] rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 text-xs font-medium text-sky-200 transition-colors hover:bg-sky-500/20"
                      >
                        {act.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Top 3 Active NOW Focus Cards */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between px-0.5">
              <h2 className="text-sm font-semibold text-slate-100">
                Active NOW Focus{' '}
                <span className="font-mono text-xs font-normal text-slate-400 tabular-nums">
                  ({pinnedNowCards.length}/3)
                </span>
              </h2>
              <button
                type="button"
                onClick={onOpenCapture}
                className="min-h-[36px] px-2 text-xs font-medium text-sky-400 hover:text-sky-300"
              >
                + New Capture
              </button>
            </div>

            {pinnedNowCards.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#242C37] bg-[#14181E]/60 p-6 text-center">
                <p className="text-sm font-medium text-slate-300">No active NOW cards pinned.</p>
                <p className="mt-1 text-xs text-slate-400">
                  Capture a voice note or pin an item from History to focus on your top 3 moves.
                </p>
                <button
                  type="button"
                  onClick={onOpenCapture}
                  className="mt-3 min-h-[44px] rounded-xl bg-sky-500 px-4 text-sm font-semibold text-slate-950 hover:bg-sky-400"
                >
                  Open Capture
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {pinnedNowCards.map((item) => (
                  <article
                    key={item.id}
                    className="rounded-2xl border border-[#242C37] bg-[#14181E] p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <h3 className="text-[15px] font-semibold leading-snug text-slate-100">
                          {item.title}
                        </h3>
                        <p className="mt-1 font-mono text-xs text-slate-400">
                          #{item.category} ·{' '}
                          <span
                            className={
                              item.status === 'waiting' ? 'text-amber-300' : 'text-sky-300'
                            }
                          >
                            {item.status === 'waiting' ? 'Waiting' : 'Open'}
                          </span>{' '}
                          · {formatTimestamp(item.updatedAt)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onTogglePin(item.id)}
                        title="Unpin from NOW"
                        aria-label="Unpin from NOW"
                        className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-[#1B2129] hover:text-slate-200"
                      >
                        <PinOff className="h-4 w-4" />
                      </button>
                    </div>

                    {item.cleanedBullets.length > 0 && (
                      <ul className="mt-2.5 space-y-1 text-sm text-slate-300">
                        {item.cleanedBullets.slice(0, 2).map((b, i) => (
                          <li key={i} className="flex gap-2 leading-snug">
                            <span className="text-slate-500">•</span>
                            <span className="min-w-0 break-words">{b}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#242C37]/80 pt-3">
                      <button
                        type="button"
                        onClick={() => onUpdateStatus(item.id, 'done')}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 text-xs font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Mark Done
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateStatus(item.id, item.status === 'waiting' ? 'open' : 'waiting')
                        }
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#242C37] bg-[#1B2129] px-3 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500"
                      >
                        <Clock className="h-3.5 w-3.5 text-amber-400" />
                        {item.status === 'waiting' ? 'Move to Open' : 'Set Waiting'}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Today's Status Counts, Portable Snapshot I/O, and History Entry */}
        <div className="space-y-4 lg:col-span-5">
          {/* Today's Status Counts */}
          <section className="rounded-2xl border border-[#242C37] bg-[#14181E] p-4">
            <h2 className="text-sm font-semibold text-slate-100">Today&apos;s Status</h2>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-[#242C37] bg-[#0B0D10] p-3 text-center">
                <p className="font-mono text-2xl font-bold text-sky-300 tabular-nums">{openCount}</p>
                <p className="mt-0.5 text-xs text-slate-400">Open</p>
              </div>
              <div className="rounded-xl border border-[#242C37] bg-[#0B0D10] p-3 text-center">
                <p className="font-mono text-2xl font-bold text-amber-300 tabular-nums">
                  {waitingCount}
                </p>
                <p className="mt-0.5 text-xs text-slate-400">Waiting</p>
              </div>
              <div className="rounded-xl border border-[#242C37] bg-[#0B0D10] p-3 text-center">
                <p className="font-mono text-2xl font-bold text-emerald-300 tabular-nums">
                  {doneCount}
                </p>
                <p className="mt-0.5 text-xs text-slate-400">Done</p>
              </div>
            </div>
          </section>

          {/* Portable Hub Snapshots (No chatgpt.site needed) */}
          <section className="rounded-2xl border border-[#242C37] bg-[#14181E] p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100">Portable Hub Backup</h2>
              <span className="font-mono text-[11px] text-slate-400">
                {lastBackupAt ? `Saved ${formatTimestamp(lastBackupAt)}` : 'Local Only'}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              Import J Command OS <span className="font-mono text-slate-300">hub_items</span> or full
              snapshots, or export an offline backup file anytime.
            </p>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileImport}
              className="hidden"
            />

            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#242C37] bg-[#1B2129] px-3 text-xs font-semibold text-slate-100 transition-colors hover:border-sky-500/50 active:scale-[0.98]"
              >
                <Upload className="h-4 w-4 text-sky-400" />
                <span className="whitespace-nowrap">Import JSON</span>
              </button>
              <button
                type="button"
                onClick={onExportBackup}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-3 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 active:scale-[0.98]"
              >
                <Download className="h-4 w-4" />
                <span className="whitespace-nowrap">Export Backup</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowPasteImport((v) => !v)}
              className="mt-2.5 w-full min-h-[38px] rounded-lg text-xs font-medium text-slate-400 hover:bg-[#1B2129] hover:text-slate-200"
            >
              {showPasteImport ? 'Hide Paste JSON Box' : 'Or Paste JSON Snapshot Directly'}
            </button>

            {showPasteImport && (
              <div className="mt-2 space-y-2">
                <textarea
                  value={pasteJson}
                  onChange={(e) => setPasteJson(e.target.value)}
                  rows={4}
                  placeholder='Paste full backup or {"hub_items":[...]}'
                  className="w-full rounded-xl border border-[#242C37] bg-[#0B0D10] p-3 font-mono text-xs text-slate-200 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!pasteJson.trim()) return;
                    onImportSnapshotText(pasteJson);
                    setPasteJson('');
                    setShowPasteImport(false);
                  }}
                  className="min-h-[42px] w-full rounded-xl bg-emerald-500 px-4 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                >
                  Merge Pasted Snapshot
                </button>
              </div>
            )}
          </section>

          {/* Direct History & Recoverable Trash Card */}
          <button
            type="button"
            onClick={onOpenHistory}
            className="flex min-h-[60px] w-full items-center justify-between gap-3 rounded-2xl border border-[#242C37] bg-[#14181E] p-4 text-left transition-colors hover:border-slate-500 active:scale-[0.99]"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1B2129] text-slate-300">
                <Archive className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-100">History &amp; Recoverable Trash</p>
                <p className="font-mono text-xs text-slate-400 tabular-nums">
                  {activeItems.length} saved · {trashCount} in trash
                </p>
              </div>
            </div>
            <span className="shrink-0 text-xs font-semibold text-sky-400">Open</span>
          </button>
        </div>
      </div>
    </div>
  );
};
