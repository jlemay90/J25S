import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, Check, RotateCcw, ShieldCheck, X } from 'lucide-react';
import { PortableBackendsConfig } from '../types';
import { DEFAULT_BACKENDS_CONFIG } from '../lib/storage';

interface BackendConfigDrawerProps {
  open: boolean;
  config: PortableBackendsConfig;
  onClose: () => void;
  onSave: (next: PortableBackendsConfig) => void;
  onNotify: (msg: string) => void;
}

const SECRET_KEY_PATTERN = /"(api_?key|secret|token|password|auth_?header|private_?key|bearer)"\s*:/i;

export const BackendConfigDrawer: React.FC<BackendConfigDrawerProps> = ({
  open,
  config,
  onClose,
  onSave,
  onNotify,
}) => {
  const [rawJson, setRawJson] = useState(() => JSON.stringify(config, null, 2));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setRawJson(JSON.stringify(config, null, 2));
      setError(null);
    }
  }, [open, config]);

  if (!open) return null;

  const handleSwapRoles = () => {
    try {
      const parsed = JSON.parse(rawJson) as PortableBackendsConfig;
      const oldPrimary = parsed.primary_writer;
      const oldSecondary = parsed.secondary;
      if (!oldPrimary || !oldSecondary) {
        setError('Define both primary_writer and secondary before swapping.');
        return;
      }
      const next: PortableBackendsConfig = {
        ...parsed,
        updated_at: new Date().toISOString(),
        primary_writer: oldSecondary,
        secondary: oldPrimary,
        backends: { ...parsed.backends },
      };
      if (next.backends[oldSecondary]) {
        next.backends[oldSecondary] = { ...next.backends[oldSecondary], role: 'primary_writer' };
      }
      if (next.backends[oldPrimary]) {
        next.backends[oldPrimary] = { ...next.backends[oldPrimary], role: 'secondary' };
      }
      setRawJson(JSON.stringify(next, null, 2));
      setError(null);
    } catch {
      setError('Fix JSON syntax first before swapping roles.');
    }
  };

  const handleSave = () => {
    if (SECRET_KEY_PATTERN.test(rawJson)) {
      setError(
        'Blocked: Portable backends.json metadata must contain ZERO secrets (remove api_key / token / secret / password fields).'
      );
      return;
    }
    try {
      const parsed = JSON.parse(rawJson) as PortableBackendsConfig;
      if (!parsed.primary_writer || !parsed.backends || typeof parsed.backends !== 'object') {
        setError('JSON must include "primary_writer", "secondary", and "backends" map.');
        return;
      }
      parsed.updated_at = new Date().toISOString();
      onSave(parsed);
      onNotify(`Saved backends.json (primary_writer: ${parsed.primary_writer}).`);
      onClose();
    } catch (err) {
      setError(`Invalid JSON: ${err instanceof Error ? err.message : 'parse error'}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col rounded-t-3xl border border-[#242C37] bg-[#14181E] shadow-2xl sm:rounded-2xl">
        <div className="mx-auto mt-3 h-1.5 w-10 rounded-full bg-slate-700 sm:hidden" />

        <div className="flex items-center justify-between border-b border-[#242C37] px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">Portable Backend Config</h2>
            <p className="font-mono text-xs text-slate-400">backends.json metadata · zero secrets</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close backend config drawer"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-400 hover:bg-[#1B2129] hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              Primary writer: <strong className="font-mono">{config.primary_writer}</strong> ·
              Secondary: <strong className="font-mono">{config.secondary}</strong>
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleSwapRoles}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 text-xs font-semibold text-sky-200 hover:bg-sky-500/20"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Swap Primary / Secondary
            </button>
            <button
              type="button"
              onClick={() => {
                setRawJson(JSON.stringify(DEFAULT_BACKENDS_CONFIG, null, 2));
                setError(null);
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#242C37] bg-[#1B2129] px-3 text-xs font-medium text-slate-300 hover:border-slate-500"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Default Preset
            </button>
          </div>

          {error && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="backends-json-editor" className="mb-1.5 block text-xs font-medium text-slate-400">
              Paste or Edit backends.json
            </label>
            <textarea
              id="backends-json-editor"
              value={rawJson}
              onChange={(e) => {
                setRawJson(e.target.value);
                setError(null);
              }}
              rows={13}
              spellCheck={false}
              className="w-full rounded-xl border border-[#242C37] bg-[#0B0D10] p-3 font-mono text-xs leading-relaxed text-slate-200 focus:border-sky-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex items-center gap-2.5 border-t border-[#242C37] p-4 pb-safe">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[46px] flex-1 rounded-xl border border-[#242C37] bg-[#1B2129] text-sm font-semibold text-slate-300 hover:border-slate-500"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex min-h-[46px] flex-[2] items-center justify-center gap-2 rounded-xl bg-sky-500 text-sm font-semibold text-slate-950 hover:bg-sky-400"
          >
            <Check className="h-4 w-4" />
            Save backends.json
          </button>
        </div>
      </div>
    </div>
  );
};
