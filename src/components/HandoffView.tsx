import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2, FileText, Share2, Sparkles } from 'lucide-react';
import {
  CaptureItem,
  GemmaRuntimeSettings,
  PortableBackendsConfig,
} from '../types';
import { buildHubItemsExport } from '../lib/storage';
import {
  formatGemmaTurnPrompt,
  GemmaRuntimeStatus,
  runHandoffSynthesisAgent,
} from '../lib/gemmaRuntime';
import { copyTextToClipboard, downloadTextFile, formatTimestamp } from '../lib/format';

interface HandoffViewProps {
  captures: CaptureItem[];
  backendsConfig: PortableBackendsConfig;
  gemmaSettings: GemmaRuntimeSettings;
  gemmaStatus: GemmaRuntimeStatus;
  onNotify: (msg: string) => void;
}

export const HandoffView: React.FC<HandoffViewProps> = ({
  captures,
  backendsConfig,
  gemmaSettings,
  gemmaStatus,
  onNotify,
}) => {
  const activeCaptures = useMemo(
    () =>
      captures
        .filter((c) => !c.deletedAt)
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()),
    [captures]
  );

  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    activeCaptures.filter((c) => c.status !== 'done').map((c) => c.id)
  );
  const [previewTab, setPreviewTab] = useState<'markdown' | 'json'>('markdown');
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [copiedTarget, setCopiedTarget] = useState<'md' | 'json' | null>(null);

  const selectedItems = useMemo(() => {
    const idSet = new Set(selectedIds);
    return activeCaptures.filter((c) => idSet.has(c.id));
  }, [activeCaptures, selectedIds]);

  const toggleItem = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const markdownBlock = useMemo(() => {
    const primaryLabel =
      backendsConfig.backends[backendsConfig.primary_writer]?.label ?? backendsConfig.primary_writer;
    const secondaryLabel =
      backendsConfig.backends[backendsConfig.secondary]?.label ?? backendsConfig.secondary;

    const lines: string[] = [
      '# J Phone Agent — Cross-Agent Handoff Brief',
      `Generated: ${new Date().toISOString()}`,
      `Primary Writer: ${primaryLabel} (\`${backendsConfig.primary_writer}\`) · Secondary: ${secondaryLabel} (\`${backendsConfig.secondary}\`)`,
      `Items Included: ${selectedItems.length}`,
      '',
    ];

    if (aiSummary) {
      lines.push('## On-Phone AI Executive Summary', aiSummary, '');
    }

    lines.push('## Structured Local Captures');
    if (selectedItems.length === 0) {
      lines.push('_No captures selected._');
    } else {
      for (const item of selectedItems) {
        lines.push(
          `### ${item.title}`,
          `- Meta: \`#${item.category}\` · Status: \`${item.status}\`${item.pinnedNow ? ' · Pinned NOW' : ''} · ID: \`${item.id}\` · Updated: \`${item.updatedAt}\``
        );
        const bullets = item.cleanedBullets.length > 0 ? item.cleanedBullets : [item.rawText];
        for (const b of bullets) {
          lines.push(`- ${b}`);
        }
        if (item.comedyPunchup) {
          lines.push(`- Comedy Setup: ${item.comedyPunchup.setup}`);
          for (const t of item.comedyPunchup.tags) {
            lines.push(`  - Tag: ${t}`);
          }
        }
        lines.push('');
      }
    }

    lines.push(
      '---',
      '_Ready for ChatGPT, Gemini, Manus, or Google AI Edge Gallery. Preserve item IDs if proposing updates for J Command OS._'
    );

    return lines.join('\n');
  }, [selectedItems, backendsConfig, aiSummary]);

  const hubItemsJson = useMemo(() => {
    const payload = {
      schema: 'j_command_os_hub_items_v1',
      exported_at: new Date().toISOString(),
      primary_writer: backendsConfig.primary_writer,
      secondary: backendsConfig.secondary,
      hub_items: buildHubItemsExport(selectedItems),
    };
    return JSON.stringify(payload, null, 2);
  }, [selectedItems, backendsConfig]);

  const handleSynthesize = async () => {
    if (selectedItems.length === 0 || aiBusy) return;
    setAiBusy(true);
    try {
      const res = await runHandoffSynthesisAgent(
        selectedItems,
        backendsConfig,
        gemmaSettings,
        (chunk) => setAiSummary(chunk)
      );
      setAiSummary(res.summary);
      setPreviewTab('markdown');
      onNotify(
        `Handoff summary generated via ${
          res.provider === 'local-rules' ? 'Local Rules Mode' : 'On-Phone Gemma AI'
        }.`
      );
    } finally {
      setAiBusy(false);
    }
  };

  const handleCopy = async (kind: 'md' | 'json') => {
    const text = kind === 'md' ? markdownBlock : hubItemsJson;
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedTarget(kind);
      onNotify(
        kind === 'md'
          ? 'Copied Markdown handoff block (ready for ChatGPT, Gemini, or Manus).'
          : 'Copied J Command OS hub_items JSON.'
      );
      setTimeout(() => setCopiedTarget((prev) => (prev === kind ? null : prev)), 1800);
    }
  };

  const handleShareToGallery = async () => {
    const prompt = formatGemmaTurnPrompt(
      'You are reviewing a J Phone Agent handoff brief. Summarize top 3 immediate next moves.',
      markdownBlock
    );
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'J Phone Agent Handoff → AI Edge Gallery',
          text: prompt,
        });
        onNotify('Shared handoff brief to Android Share sheet.');
        return;
      } catch {
        // fallback to clipboard
      }
    }
    const ok = await copyTextToClipboard(prompt);
    onNotify(ok ? 'Copied Gemma turn-formatted handoff for AI Edge Gallery.' : 'Copy failed.');
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left: Capture Picker */}
      <section className="space-y-3 rounded-2xl border border-[#242C37] bg-[#14181E] p-4 lg:col-span-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">Select Captures</h2>
            <p className="font-mono text-xs text-slate-400 tabular-nums">
              {selectedItems.length} of {activeCaptures.length} selected
            </p>
          </div>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedIds(activeCaptures.filter((c) => c.pinnedNow).map((c) => c.id))}
              className="min-h-[34px] rounded-lg border border-[#242C37] bg-[#0B0D10] px-2.5 text-xs font-medium text-slate-300 hover:border-slate-500"
            >
              NOW
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(activeCaptures.map((c) => c.id))}
              className="min-h-[34px] rounded-lg border border-[#242C37] bg-[#0B0D10] px-2.5 text-xs font-medium text-slate-300 hover:border-slate-500"
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="min-h-[34px] rounded-lg border border-[#242C37] bg-[#0B0D10] px-2.5 text-xs font-medium text-slate-400 hover:text-slate-200"
            >
              Clear
            </button>
          </div>
        </div>

        <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1 lg:max-h-[420px]">
          {activeCaptures.map((item) => {
            const checked = selectedIds.includes(item.id);
            return (
              <label
                key={item.id}
                className={`flex min-h-[52px] cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
                  checked
                    ? 'border-sky-500/50 bg-sky-500/10'
                    : 'border-[#242C37] bg-[#0B0D10] hover:border-slate-600'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleItem(item.id)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-sky-400"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-100">{item.title}</p>
                  <p className="font-mono text-[11px] text-slate-400">
                    #{item.category} · {item.status} · {formatTimestamp(item.updatedAt)}
                  </p>
                </div>
              </label>
            );
          })}
          {activeCaptures.length === 0 && (
            <p className="py-6 text-center text-xs text-slate-400">No active captures yet.</p>
          )}
        </div>

        <button
          type="button"
          disabled={selectedItems.length === 0 || aiBusy}
          onClick={handleSynthesize}
          className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/15 px-4 text-sm font-semibold text-sky-200 transition-colors hover:bg-sky-500/25 disabled:opacity-40"
        >
          <Sparkles className={`h-4 w-4 ${aiBusy ? 'animate-spin' : ''}`} />
          {aiBusy ? 'Synthesizing Locally...' : `Summarize (${gemmaStatus.badgeText})`}
        </button>
      </section>

      {/* Right: One-Tap Export Actions & Live Preview */}
      <section className="space-y-4 rounded-2xl border border-[#242C37] bg-[#14181E] p-4 lg:col-span-7">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => handleCopy('md')}
            className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 text-sm font-semibold text-slate-950 transition-colors hover:bg-sky-400 active:scale-[0.98]"
          >
            {copiedTarget === 'md' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            <span className="whitespace-nowrap">
              {copiedTarget === 'md' ? 'Copied Markdown!' : 'Copy Markdown Handoff'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleCopy('json')}
            className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 text-sm font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/25 active:scale-[0.98]"
          >
            {copiedTarget === 'json' ? <Check className="h-4 w-4" /> : <FileCode2 className="h-4 w-4" />}
            <span className="whitespace-nowrap">
              {copiedTarget === 'json' ? 'Copied J-OS JSON!' : 'Copy J Command OS JSON'}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex rounded-xl border border-[#242C37] bg-[#0B0D10] p-1">
            <button
              type="button"
              onClick={() => setPreviewTab('markdown')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
                previewTab === 'markdown' ? 'bg-[#1B2129] text-slate-100' : 'text-slate-400'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              Markdown Brief
            </button>
            <button
              type="button"
              onClick={() => setPreviewTab('json')}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
                previewTab === 'json' ? 'bg-[#1B2129] text-slate-100' : 'text-slate-400'
              }`}
            >
              <FileCode2 className="h-3.5 w-3.5" />
              hub_items JSON
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleShareToGallery}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#242C37] bg-[#1B2129] px-3 text-xs font-medium text-sky-300 hover:border-sky-500/50"
            >
              <Share2 className="h-3.5 w-3.5" />
              AI Edge Gallery
            </button>
            <button
              type="button"
              onClick={() => {
                const stamp = new Date().toISOString().slice(0, 10);
                if (previewTab === 'markdown') {
                  downloadTextFile(`j-phone-handoff-${stamp}.md`, markdownBlock, 'text/markdown');
                } else {
                  downloadTextFile(`j-command-os-hub-items-${stamp}.json`, hubItemsJson, 'application/json');
                }
                onNotify(`Downloaded ${previewTab === 'markdown' ? 'Markdown' : 'hub_items JSON'} file.`);
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#242C37] bg-[#1B2129] px-3 text-xs font-medium text-slate-200 hover:border-slate-500"
            >
              <Download className="h-3.5 w-3.5" />
              File
            </button>
          </div>
        </div>

        <pre className="max-h-96 overflow-auto rounded-xl border border-[#242C37] bg-[#0B0D10] p-3.5 font-mono text-xs leading-relaxed text-slate-300 whitespace-pre-wrap break-words">
          {previewTab === 'markdown' ? markdownBlock : hubItemsJson}
        </pre>
      </section>
    </div>
  );
};
