import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  Pin,
  PinOff,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { ALL_CATEGORIES, CaptureItem, CategoryTag, ItemStatus } from '../types';
import { formatTimestamp } from '../lib/format';

interface HistoryViewProps {
  captures: CaptureItem[];
  onBackToHub: () => void;
  onUpdateStatus: (id: string, status: ItemStatus) => void;
  onTogglePin: (id: string) => void;
  onSoftDelete: (id: string) => void;
  onRestore: (id: string) => void;
  onDeleteForever: (id: string) => void;
  onEmptyTrash: () => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  captures,
  onBackToHub,
  onUpdateStatus,
  onTogglePin,
  onSoftDelete,
  onRestore,
  onDeleteForever,
  onEmptyTrash,
}) => {
  const [mode, setMode] = useState<'archive' | 'trash'>('archive');
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryTag | 'All'>('All');

  const activeItems = useMemo(() => captures.filter((c) => !c.deletedAt), [captures]);
  const trashItems = useMemo(() => captures.filter((c) => Boolean(c.deletedAt)), [captures]);

  const filtered = useMemo(() => {
    const source = mode === 'archive' ? activeItems : trashItems;
    const q = query.trim().toLowerCase();
    return source
      .filter((item) => {
        if (categoryFilter !== 'All' && item.category !== categoryFilter) return false;
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.rawText.toLowerCase().includes(q) ||
          item.cleanedBullets.some((b) => b.toLowerCase().includes(q)) ||
          item.category.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }, [activeItems, trashItems, mode, query, categoryFilter]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToHub}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#242C37] bg-[#14181E] px-3.5 text-sm font-medium text-slate-200 hover:border-slate-500"
        >
          <ArrowLeft className="h-4 w-4" />
          Hub
        </button>

        <div className="flex rounded-xl border border-[#242C37] bg-[#14181E] p-1">
          <button
            type="button"
            onClick={() => setMode('archive')}
            className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === 'archive' ? 'bg-sky-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Archive ({activeItems.length})
          </button>
          <button
            type="button"
            onClick={() => setMode('trash')}
            className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === 'trash' ? 'bg-red-500 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Trash ({trashItems.length})
          </button>
        </div>
      </div>

      {/* Search & Category Filter */}
      <div className="space-y-2.5 rounded-2xl border border-[#242C37] bg-[#14181E] p-3.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${mode === 'archive' ? 'all local captures' : 'recoverable trash'}...`}
            className="min-h-[44px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] pl-10 pr-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(['All', ...ALL_CATEGORIES] as Array<CategoryTag | 'All'>).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`min-h-[36px] rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  categoryFilter === cat
                    ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                    : 'border-[#242C37] bg-[#0B0D10] text-slate-400 hover:text-slate-200'
                }`}
              >
                {cat === 'All' ? 'All Tags' : `#${cat}`}
              </button>
            ))}
          </div>

          {mode === 'trash' && trashItems.length > 0 && (
            <button
              type="button"
              onClick={onEmptyTrash}
              className="min-h-[36px] rounded-lg border border-red-500/40 bg-red-500/10 px-3 text-xs font-semibold text-red-300 hover:bg-red-500/20"
            >
              Empty Trash
            </button>
          )}
        </div>
      </div>

      {/* Results */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#242C37] bg-[#14181E]/50 p-8 text-center text-sm text-slate-400">
          {mode === 'archive'
            ? 'No captures match your current search or filter.'
            : 'Trash is empty. Deleted items stay recoverable here until emptied.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {filtered.map((item) => (
            <article
              key={item.id}
              className="flex flex-col justify-between rounded-2xl border border-[#242C37] bg-[#14181E] p-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-[15px] font-semibold leading-snug text-slate-100">
                    {item.title}
                  </h3>
                  {mode === 'archive' && (
                    <button
                      type="button"
                      onClick={() => onTogglePin(item.id)}
                      title={item.pinnedNow ? 'Unpin from NOW' : 'Pin to NOW'}
                      aria-label={item.pinnedNow ? 'Unpin from NOW' : 'Pin to NOW'}
                      className={`flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-lg ${
                        item.pinnedNow
                          ? 'bg-sky-500/15 text-sky-300'
                          : 'text-slate-500 hover:bg-[#1B2129] hover:text-slate-200'
                      }`}
                    >
                      {item.pinnedNow ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
                    </button>
                  )}
                </div>

                <p className="mt-1 font-mono text-xs text-slate-400">
                  #{item.category} · {item.status.toUpperCase()} · {formatTimestamp(item.updatedAt)}
                </p>

                {item.cleanedBullets.length > 0 ? (
                  <ul className="mt-2.5 space-y-1 text-sm text-slate-300">
                    {item.cleanedBullets.map((b, i) => (
                      <li key={i} className="flex gap-2">
                        <span className="text-slate-500">•</span>
                        <span className="min-w-0 break-words">{b}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm text-slate-300">{item.rawText}</p>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#242C37]/80 pt-3">
                {mode === 'archive' ? (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateStatus(item.id, item.status === 'done' ? 'open' : 'done')
                      }
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#242C37] bg-[#1B2129] px-3 text-xs font-medium text-slate-200 hover:border-emerald-500/50"
                    >
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      {item.status === 'done' ? 'Reopen' : 'Done'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateStatus(item.id, item.status === 'waiting' ? 'open' : 'waiting')
                      }
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#242C37] bg-[#1B2129] px-3 text-xs font-medium text-slate-200 hover:border-amber-500/50"
                    >
                      <Clock className="h-3.5 w-3.5 text-amber-400" />
                      {item.status === 'waiting' ? 'Open' : 'Waiting'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onSoftDelete(item.id)}
                      className="ml-auto inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-500/30 px-3 text-xs font-medium text-red-300 hover:bg-red-500/15"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Trash
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onRestore(item.id)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Restore
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteForever(item.id)}
                      className="ml-auto inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-500/35 px-3 text-xs font-medium text-red-300 hover:bg-red-500/15"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete Forever
                    </button>
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
