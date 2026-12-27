import React, { useMemo, useState } from 'react';
import { Car, Check, Copy, Home, Mic, Play, Terminal, Timer } from 'lucide-react';
import { ALL_CATEGORIES, CategoryTag, TabId, ToolSubTab } from '../types';
import { copyTextToClipboard } from '../lib/format';

interface MacroDroidViewProps {
  onTestRoute: (queryString: string) => void;
  onNotify: (msg: string) => void;
}

interface TriggerRecipe {
  id: string;
  name: string;
  triggerHint: string;
  query: string;
  icon: 'car' | 'home' | 'mic' | 'timer';
}

const READY_RECIPES: TriggerRecipe[] = [
  {
    id: 'hands-free-talk',
    name: 'Hands-Free Talk → Phone & Cloud Voice Agent',
    triggerHint: 'MacroDroid Trigger: Side Button Double-Press / Car Steering Shortcut',
    query: '?tab=talk&voice=1',
    icon: 'mic',
  },
  {
    id: 'android-auto',
    name: 'Android Auto Connected → DoorDash Quick Calc',
    triggerHint: 'MacroDroid Trigger: Bluetooth / Android Auto Connected',
    query: '?tab=tools&tool=doordash',
    icon: 'car',
  },
  {
    id: 'arriving-home',
    name: 'Arriving Home → Open HUB (Home Mode)',
    triggerHint: 'MacroDroid Trigger: Geofence Enter (Home) or Home Wi-Fi Connected',
    query: '?tab=hub&mode=home',
    icon: 'home',
  },
  {
    id: 'driving-voice',
    name: 'Driving Voice Shortcut → CAPTURE + Voice + On-Phone AI',
    triggerHint: 'MacroDroid Trigger: Quick Voice Note Capture while driving',
    query: '?tab=capture&voice=1&ai=1',
    icon: 'mic',
  },
  {
    id: 'stage-timer',
    name: 'Backstage Shortcut → Stand-Up Set Timer',
    triggerHint: 'MacroDroid Trigger: Quick Settings Tile / NFC Tag',
    query: '?tab=tools&tool=timer',
    icon: 'timer',
  },
  {
    id: 'doordash-capture',
    name: 'Quick DoorDash Shift Note → CAPTURE (#DoorDash)',
    triggerHint: 'MacroDroid Trigger: Floating Action Button while dashing',
    query: '?tab=capture&tag=DoorDash',
    icon: 'car',
  },
];

export const MacroDroidView: React.FC<MacroDroidViewProps> = ({ onTestRoute, onNotify }) => {
  const defaultOrigin =
    typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : 'https://your-j-phone-agent.app/';

  const [baseUrl, setBaseUrl] = useState(defaultOrigin.replace(/\/$/, ''));
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Custom URL / Ingest builder
  const [customTab, setCustomTab] = useState<TabId>('capture');
  const [customTag, setCustomTag] = useState<CategoryTag>('DoorDash');
  const [customTool, setCustomTool] = useState<ToolSubTab>('doordash');
  const [customVoice, setCustomVoice] = useState(true);
  const [customAi, setCustomAi] = useState(true);
  const [customIngestNote, setCustomIngestNote] = useState('');
  const [customPinNow, setCustomPinNow] = useState(false);

  const builtQuery = useMemo(() => {
    const params = new URLSearchParams();
    params.set('tab', customTab);
    if (customTab === 'capture') {
      params.set('tag', customTag);
      if (customVoice) params.set('voice', '1');
      if (customAi) params.set('ai', '1');
    } else if (customTab === 'tools') {
      params.set('tool', customTool);
    } else if (customTab === 'hub') {
      params.set('mode', 'home');
    }
    if (customIngestNote.trim()) {
      params.set('ingest_note', customIngestNote.trim());
      params.set('tag', customTag);
      if (customPinNow) params.set('pin', '1');
    }
    return `?${params.toString()}`;
  }, [customTab, customTag, customTool, customVoice, customAi, customIngestNote, customPinNow]);

  const builtFullUrl = `${baseUrl}${builtQuery}`;

  const intentPayloadPreview = useMemo(() => {
    return JSON.stringify(
      {
        action: 'android.intent.action.VIEW',
        package: 'com.android.chrome',
        data_uri: `${baseUrl}/?tab=capture&tag=${customTag}&ingest_note={lv=voice_transcript}&pin=${customPinNow ? '1' : '0'}`,
        no_secrets_policy: true,
        local_mutation_only: true,
        supported_query_params: {
          tab: 'hub | capture | tools | triggers | handoff | history',
          tool: 'doordash | timer | decision',
          tag: 'Now | Idea | Comedy | DoorDash | Tech | Handoff',
          voice: '1 (starts Web Speech mic on arrival)',
          ai: '1 (queues local Gemma / On-Phone AI cleanup)',
          mode: 'home (activates arriving-home banner)',
          ingest_note: 'URL-encoded note auto-saved directly to IndexedDB on open',
          pin: '1 (pins ingested note to HUB -> NOW)',
        },
      },
      null,
      2
    );
  }, [baseUrl, customTag, customPinNow]);

  const handleCopy = async (id: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedId(id);
      onNotify('Copied MacroDroid deep-link to clipboard.');
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    }
  };

  const renderIcon = (kind: TriggerRecipe['icon']) => {
    switch (kind) {
      case 'car':
        return <Car className="h-4 w-4 text-sky-400" />;
      case 'home':
        return <Home className="h-4 w-4 text-emerald-400" />;
      case 'mic':
        return <Mic className="h-4 w-4 text-amber-400" />;
      case 'timer':
        return <Timer className="h-4 w-4 text-sky-400" />;
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left: Ready-Made MacroDroid Recipes */}
      <section className="space-y-3 lg:col-span-7">
        <div className="rounded-2xl border border-[#242C37] bg-[#14181E] p-4">
          <h2 className="text-base font-semibold text-slate-100">MacroDroid Deep-Link Triggers</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            Paste any URL below into MacroDroid&apos;s{' '}
            <span className="font-medium text-slate-200">Open Website / URL</span> action. Everything
            routes locally inside Chrome with zero cloud webhooks or secrets.
          </p>
          <div className="mt-3">
            <label htmlFor="macro-base-url" className="block text-[11px] font-medium text-slate-400">
              Hosted PWA Base URL
            </label>
            <input
              id="macro-base-url"
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value.replace(/\/$/, ''))}
              className="mt-1 min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-3 font-mono text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="space-y-2.5">
          {READY_RECIPES.map((recipe) => {
            const fullUrl = `${baseUrl}${recipe.query}`;
            const isCopied = copiedId === recipe.id;
            return (
              <article
                key={recipe.id}
                className="rounded-2xl border border-[#242C37] bg-[#14181E] p-4"
              >
                <div className="flex items-start gap-2.5">
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1B2129]">
                    {renderIcon(recipe.icon)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold text-slate-100">{recipe.name}</h3>
                    <p className="mt-0.5 text-xs text-slate-400">{recipe.triggerHint}</p>
                    <p className="mt-2 break-all rounded-lg border border-[#242C37] bg-[#0B0D10] px-2.5 py-2 font-mono text-[11px] text-sky-300">
                      {fullUrl}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy(recipe.id, fullUrl)}
                    className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-3 text-xs font-semibold text-slate-950 hover:bg-sky-400 active:scale-[0.98]"
                  >
                    {isCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {isCopied ? 'Copied URL' : 'Copy URL'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onTestRoute(recipe.query)}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#242C37] bg-[#1B2129] px-3.5 text-xs font-semibold text-slate-200 hover:border-slate-500"
                  >
                    <Play className="h-3.5 w-3.5 text-emerald-400" />
                    Test Now
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Right: Custom Builder & Webhook/Intent Payload Preview */}
      <section className="space-y-4 lg:col-span-5">
        <div className="space-y-3 rounded-2xl border border-[#242C37] bg-[#14181E] p-4">
          <h3 className="text-sm font-semibold text-slate-100">Custom Deep-Link &amp; Note Ingest</h3>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-slate-400">Target Screen</label>
              <select
                value={customTab}
                onChange={(e) => setCustomTab(e.target.value as TabId)}
                className="mt-1 min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-2.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              >
                <option value="hub">Hub</option>
                <option value="talk">Talk (Phone &amp; Cloud Voice)</option>
                <option value="capture">Capture</option>
                <option value="connect">Connect (Connectors &amp; Skills)</option>
                <option value="tools">Agent Tools</option>
                <option value="handoff">Handoff</option>
                <option value="history">History</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400">Category Tag</label>
              <select
                value={customTag}
                onChange={(e) => setCustomTag(e.target.value as CategoryTag)}
                className="mt-1 min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-2.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              >
                {ALL_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    #{c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {customTab === 'tools' && (
            <div>
              <label className="block text-[11px] text-slate-400">Specific Tool</label>
              <select
                value={customTool}
                onChange={(e) => setCustomTool(e.target.value as ToolSubTab)}
                className="mt-1 min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-2.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              >
                <option value="doordash">DoorDash Quick Calc</option>
                <option value="timer">Stand-Up Set Timer</option>
                <option value="decision">3-Question Decision Check</option>
              </select>
            </div>
          )}

          {customTab === 'capture' && (
            <div className="flex flex-wrap gap-3">
              <label className="flex min-h-[36px] cursor-pointer items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={customVoice}
                  onChange={(e) => setCustomVoice(e.target.checked)}
                  className="h-4 w-4 accent-sky-400"
                />
                Auto-start Voice Mic
              </label>
              <label className="flex min-h-[36px] cursor-pointer items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={customAi}
                  onChange={(e) => setCustomAi(e.target.checked)}
                  className="h-4 w-4 accent-sky-400"
                />
                Auto-run On-Phone AI
              </label>
            </div>
          )}

          <div>
            <label className="block text-[11px] text-slate-400">
              Optional Auto-Ingest Note (saved locally on open)
            </label>
            <input
              type="text"
              value={customIngestNote}
              onChange={(e) => setCustomIngestNote(e.target.value)}
              placeholder="e.g. Shift started at downtown zone"
              className="mt-1 min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <label className="flex min-h-[34px] cursor-pointer items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={customPinNow}
              onChange={(e) => setCustomPinNow(e.target.checked)}
              className="h-4 w-4 accent-sky-400"
            />
            Pin ingested note directly to HUB → NOW
          </label>

          <p className="break-all rounded-xl border border-[#242C37] bg-[#0B0D10] p-3 font-mono text-[11px] text-emerald-300">
            {builtFullUrl}
          </p>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleCopy('custom-url', builtFullUrl)}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-3 text-xs font-semibold text-slate-950 hover:bg-sky-400"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy Custom URL
            </button>
            <button
              type="button"
              onClick={() => onTestRoute(builtQuery)}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#242C37] bg-[#1B2129] px-3 text-xs font-semibold text-slate-200 hover:border-slate-500"
            >
              <Play className="h-3.5 w-3.5 text-emerald-400" />
              Run Locally
            </button>
          </div>
        </div>

        {/* Webhook / Intent Payload Preview (No Secrets) */}
        <div className="space-y-2.5 rounded-2xl border border-[#242C37] bg-[#14181E] p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                Intent / Local Payload Schema
              </h3>
            </div>
            <button
              type="button"
              onClick={() => handleCopy('intent-json', intentPayloadPreview)}
              className="min-h-[34px] rounded-lg border border-[#242C37] bg-[#1B2129] px-2.5 text-xs font-medium text-slate-200 hover:border-slate-500"
            >
              Copy JSON
            </button>
          </div>
          <pre className="max-h-64 overflow-auto rounded-xl border border-[#242C37] bg-[#0B0D10] p-3 font-mono text-[11px] leading-relaxed text-slate-300">
            {intentPayloadPreview}
          </pre>
        </div>
      </section>
    </div>
  );
};
