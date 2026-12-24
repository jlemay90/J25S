import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Mic,
  MicOff,
  Pin,
  Sparkles,
  Wand2,
} from 'lucide-react';
import {
  ALL_CATEGORIES,
  AgentCommandResult,
  AiProviderId,
  CaptureItem,
  CategoryTag,
  ComedyPunchup,
  GemmaRuntimeSettings,
} from '../types';
import {
  GemmaRuntimeStatus,
  runCaptureCleanupAgent,
  runComedyPunchupAgent,
} from '../lib/gemmaRuntime';

interface CaptureViewProps {
  initialTag?: CategoryTag;
  autoStartVoice?: boolean;
  autoRunAi?: boolean;
  gemmaSettings: GemmaRuntimeSettings;
  gemmaStatus: GemmaRuntimeStatus;
  onSaveCapture: (item: Omit<CaptureItem, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>) => void;
  onAskAgent: (query:string) => Promise<AgentCommandResult>;
  onConsumeDeepLinkFlags: () => void;
  onNotify: (msg: string) => void;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
}

export const CaptureView: React.FC<CaptureViewProps> = ({
  initialTag,
  autoStartVoice,
  autoRunAi,
  gemmaSettings,
  gemmaStatus,
  onSaveCapture,
  onAskAgent,
  onConsumeDeepLinkFlags,
  onNotify,
}) => {
  const [rawText, setRawText] = useState('');
  const [interimText, setInterimText] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<CategoryTag>(initialTag ?? 'Now');
  const [cleanedBullets, setCleanedBullets] = useState<string[]>([]);
  const [comedyPunchup, setComedyPunchup] = useState<ComedyPunchup | undefined>(undefined);
  const [pinToNow, setPinToNow] = useState(initialTag === 'Now' || !initialTag);
  const [isListening, setIsListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [streamPreview, setStreamPreview] = useState('');
  const [aiModeUsed, setAiModeUsed] = useState<AiProviderId | 'manual'>('manual');
  const [autoAiQueued, setAutoAiQueued] = useState(Boolean(autoRunAi));
  const [chatBusy,setChatBusy] = useState(false);
  const [chatResult,setChatResult] = useState<AgentCommandResult | null>(null);
  const [chatError,setChatError] = useState('');
  const voicePurposeRef=useRef<'capture'|'ask'>('capture');

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const rawTextRef = useRef(rawText);
  rawTextRef.current = rawText;

  useEffect(() => {
    if (initialTag) {
      setCategory(initialTag);
      setPinToNow(initialTag === 'Now');
    }
  }, [initialTag]);

  const stopVoice = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore stop error
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
    setInterimText('');
  };

  const startVoice = (purpose:'capture'|'ask'='capture') => {
    if(chatBusy || aiBusy) return;
    voicePurposeRef.current=purpose;
    setVoiceError(null);
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceError('Web Speech API is unavailable in this browser. Type your note directly below.');
      return;
    }

    stopVoice();
    try {
      const rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = 'en-US';

      rec.onresult = (event) => {
        let finalAdd = '';
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            finalAdd += piece + ' ';
          } else {
            interim += piece;
          }
        }
        if (finalAdd) {
          setRawText((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${finalAdd.trim()}`);
        }
        setInterimText(interim);
      };

      rec.onerror = (ev) => {
        if (ev.error === 'not-allowed') {
          setVoiceError('Microphone permission blocked. Allow mic access in Chrome site settings.');
        } else if (ev.error !== 'no-speech') {
          setVoiceError(`Voice capture paused (${ev.error}). You can keep typing anytime.`);
        }
        setIsListening(false);
      };

      rec.onend = () => {
        setIsListening(false);
        setInterimText('');
        if (voicePurposeRef.current==='ask' && rawTextRef.current.trim().length > 4) {
          voicePurposeRef.current='capture';
          void handleAskGemma(rawTextRef.current);
        } else if (autoAiQueued && rawTextRef.current.trim().length > 4) {
          setAutoAiQueued(false);
          void handleRunOnPhoneAi(rawTextRef.current);
        }
      };

      recognitionRef.current = rec;
      rec.start();
      setIsListening(true);
    } catch {
      setVoiceError('Could not start voice recognition. Tap the mic again or type below.');
      setIsListening(false);
    }
  };

  // Handle MacroDroid ?tab=capture&voice=1&ai=1 deep-link arrival
  useEffect(() => {
    if (autoStartVoice || autoRunAi) {
      if (autoRunAi) setAutoAiQueued(true);
      if (autoStartVoice) {
        startVoice();
      }
      onConsumeDeepLinkFlags();
    }
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStartVoice, autoRunAi]);

  const handleRunOnPhoneAi = async (overrideText?: string) => {
    const source = (overrideText ?? rawText).trim();
    if (!source || aiBusy) return;
    setAiBusy(true);
    setStreamPreview('');
    try {
      const result = await runCaptureCleanupAgent(source, gemmaSettings, (chunk) => {
        setStreamPreview(chunk);
      });
      setTitle(result.title);
      setCleanedBullets(result.cleanedBullets);
      setCategory(result.suggestedTag);
      if (result.suggestedTag === 'Now') setPinToNow(true);
      setAiModeUsed(result.provider);
      onNotify(`Structured via ${result.provider === 'local-rules' ? 'Local Rules Mode' : 'On-Phone Gemma AI'}`);
    } finally {
      setAiBusy(false);
      setStreamPreview('');
    }
  };

  const handleComedyPunchup = async () => {
    const source = rawText.trim() || title.trim();
    if (!source || aiBusy) return;
    setAiBusy(true);
    setStreamPreview('');
    try {
      const { punchup, provider } = await runComedyPunchupAgent(source, gemmaSettings, (chunk) => {
        setStreamPreview(chunk);
      });
      setComedyPunchup(punchup);
      setCategory('Comedy');
      setAiModeUsed(provider);
      if (!title.trim()) {
        setTitle(source.split(/\s+/).slice(0, 7).join(' '));
      }
      onNotify('Comedy premise tightened locally.');
    } finally {
      setAiBusy(false);
      setStreamPreview('');
    }
  };

  const handleAskGemma = async (overrideText?:string) => {
    const q=(overrideText ?? rawText).trim();
    if(!q || chatBusy || aiBusy)return;
    setChatBusy(true);setChatResult(null);setChatError('');
    try {const r=await onAskAgent(q);setChatResult(r)}
    catch(e){setChatError(e instanceof Error?e.message:'Local model request failed.')}
    finally{setChatBusy(false)}
  };

  const handleSave = () => {
    const body = rawText.trim();
    if (!body && !title.trim()) {
      onNotify('Add a voice note or text before saving.');
      return;
    }
    stopVoice();
    const finalTitle =
      title.trim() ||
      body
        .split(/\s+/)
        .slice(0, 8)
        .join(' ')
        .replace(/[.?!,:;]+$/, '');

    const bullets =
      cleanedBullets.length > 0
        ? cleanedBullets
        : body
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean);

    onSaveCapture({
      title: finalTitle || 'Quick Capture',
      rawText: body || finalTitle,
      cleanedBullets: bullets,
      comedyPunchup,
      category,
      status: 'open',
      pinnedNow: pinToNow,
      aiModeUsed,
    });

    // Reset form cleanly for next instant capture
    setRawText('');
    setInterimText('');
    setTitle('');
    setCleanedBullets([]);
    setComedyPunchup(undefined);
    setAiModeUsed('manual');
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Primary Voice + Text Capture Panel */}
      <section className="space-y-4 rounded-2xl border border-[#242C37] bg-[#14181E] p-4 lg:col-span-7">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">Quick Capture</h2>
            <p className="font-mono text-xs text-slate-400">
              {gemmaStatus.badgeText} · Auto-timestamped locally
            </p>
          </div>
          <button
            type="button"
            onClick={isListening ? stopVoice : () => startVoice('capture')}
            className={`inline-flex min-h-[48px] items-center gap-2 rounded-xl px-4 text-sm font-semibold transition-all active:scale-[0.98] ${
              isListening
                ? 'bg-red-500 text-white shadow-lg shadow-red-500/20'
                : 'bg-sky-500 text-slate-950 hover:bg-sky-400'
            }`}
          >
            {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            <span className="whitespace-nowrap">{isListening ? 'Stop Mic' : 'Voice Capture'}</span>
          </button>
        </div>

        {voiceError && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
            {voiceError}
          </div>
        )}

        <div>
          <label htmlFor="capture-raw-input" className="mb-1.5 block text-xs font-medium text-slate-400">
            Raw Voice Transcript or Quick Note
          </label>
          <textarea
            id="capture-raw-input"
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            rows={5}
            placeholder="Tap Voice Capture or type raw thoughts, DoorDash notes, comedy bits, or handoff tasks..."
            className="w-full rounded-xl border border-[#242C37] bg-[#0B0D10] p-3.5 text-[15px] leading-relaxed text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
          />
          {interimText && (
            <p className="mt-1.5 font-mono text-xs text-sky-300">
              Listening: {interimText}...
            </p>
          )}
        </div>

        {/* Category Selector Buttons */}
        <div>
          <p className="mb-2 text-xs font-medium text-slate-400">Category Tag</p>
          <div className="flex flex-wrap gap-2">
            {ALL_CATEGORIES.map((tag) => {
              const active = category === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => {
                    setCategory(tag);
                    if (tag === 'Now') setPinToNow(true);
                  }}
                  className={`min-h-[40px] rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                      : 'border-[#242C37] bg-[#0B0D10] text-slate-400 hover:border-slate-500 hover:text-slate-200'
                  }`}
                >
                  #{tag}
                </button>
              );
            })}
          </div>
        </div>

        <section className="space-y-3 rounded-xl border border-[#242C37] bg-[#0B0D10] p-3">
          <button type="button" onClick={() => startVoice('ask')} disabled={chatBusy || aiBusy || isListening}
            className="min-h-[46px] w-full rounded-xl border border-sky-500/40 bg-sky-500/15 px-4 text-sm font-semibold text-sky-200 disabled:opacity-40">
            Speak to Gemma — Ask, Don't Save
          </button>
          <button type="button" onClick={() => void handleAskGemma()} disabled={!rawText.trim() || chatBusy || aiBusy}
            className="min-h-[46px] w-full rounded-xl bg-sky-500 px-4 text-sm font-semibold text-slate-950 disabled:opacity-40">
            {chatBusy ? 'Gemma generating...' : 'Ask Gemma — Get an Answer'}
          </button>
          <p className="text-xs text-slate-400">
            Questions go to the selected in-app AI engine. Notes are not saved automatically.
            Browser voice transcription may require online speech services; Gemma inference itself is local when loaded.
          </p>
          {chatError && <p role="alert" className="text-xs text-red-300">{chatError}</p>}
          {chatResult && <div role="status" className="space-y-2 rounded-lg border border-[#242C37] bg-[#14181E] p-3">
            <p className="font-mono text-xs text-sky-300">{chatResult.providerLabel} · {chatResult.latencyMs}ms</p>
            <p className="whitespace-pre-line text-sm leading-relaxed text-slate-100">{chatResult.reply}</p>
          </div>}
        </section>

        {/* On-Phone AI Action Row */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            disabled={aiBusy || !rawText.trim()}
            onClick={() => handleRunOnPhoneAi()}
            className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/15 px-4 text-sm font-semibold text-sky-200 transition-colors hover:bg-sky-500/25 active:scale-[0.98] disabled:opacity-40"
          >
            <Sparkles className={`h-4 w-4 ${aiBusy ? 'animate-spin' : ''}`} />
            <span className="whitespace-nowrap">{aiBusy ? 'Running Local AI...' : 'Run On-Phone AI'}</span>
          </button>

          <button
            type="button"
            disabled={aiBusy || (!rawText.trim() && !title.trim())}
            onClick={handleComedyPunchup}
            className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#242C37] bg-[#1B2129] px-4 text-sm font-semibold text-slate-100 transition-colors hover:border-amber-400/50 hover:text-amber-200 active:scale-[0.98] disabled:opacity-40"
          >
            <Wand2 className="h-4 w-4 text-amber-400" />
            <span className="whitespace-nowrap">Tighten Comedy Premise</span>
          </button>
        </div>

        {streamPreview && (
          <div className="rounded-xl border border-sky-500/30 bg-[#0B0D10] p-3 font-mono text-xs text-sky-200">
            {streamPreview}
          </div>
        )}
      </section>

      {/* Structured Output & Save Panel */}
      <section className="space-y-4 rounded-2xl border border-[#242C37] bg-[#14181E] p-4 lg:col-span-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-100">Structured Entry Preview</h3>
          <span className="font-mono text-[11px] text-slate-400">#{category}</span>
        </div>

        <div>
          <label htmlFor="capture-title-input" className="mb-1.5 block text-xs font-medium text-slate-400">
            Title (auto-generated or custom)
          </label>
          <input
            id="capture-title-input"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Crisp entry title..."
            className="min-h-[44px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
          />
        </div>

        {cleanedBullets.length > 0 && (
          <div className="rounded-xl border border-[#242C37] bg-[#0B0D10] p-3.5">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-medium text-slate-400">Cleaned Bullets</p>
              <button
                type="button"
                onClick={() => setCleanedBullets([])}
                className="text-xs text-slate-500 hover:text-slate-300"
              >
                Clear
              </button>
            </div>
            <ul className="space-y-1.5 text-sm text-slate-200">
              {cleanedBullets.map((b, i) => (
                <li key={i} className="flex gap-2">
                  <span className="text-sky-400">•</span>
                  <span className="min-w-0 break-words">{b}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {comedyPunchup && (
          <div className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5">
            <p className="text-xs font-semibold text-amber-300">Comedy Punch-Up</p>
            <p className="text-sm font-medium text-slate-100">{comedyPunchup.setup}</p>
            <ul className="space-y-1 text-xs text-slate-300">
              {comedyPunchup.tags.map((t, i) => (
                <li key={i} className="flex gap-2">
                  <span className="font-mono text-amber-400">T{i + 1}</span>
                  <span>{t}</span>
                </li>
              ))}
            </ul>
            {comedyPunchup.callbackIdea && (
              <p className="border-t border-amber-500/20 pt-2 text-xs text-amber-200/90">
                Callback: {comedyPunchup.callbackIdea}
              </p>
            )}
          </div>
        )}

        <label className="flex min-h-[44px] cursor-pointer items-center justify-between rounded-xl border border-[#242C37] bg-[#0B0D10] px-3.5 py-2">
          <span className="flex items-center gap-2 text-sm text-slate-200">
            <Pin className={`h-4 w-4 ${pinToNow ? 'text-sky-400' : 'text-slate-500'}`} />
            Pin directly to HUB → NOW
          </span>
          <input
            type="checkbox"
            checked={pinToNow}
            onChange={(e) => setPinToNow(e.target.checked)}
            className="h-5 w-5 accent-sky-400"
          />
        </label>

        <button
          type="button"
          onClick={handleSave}
          disabled={!rawText.trim() && !title.trim()}
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-400 active:scale-[0.98] disabled:opacity-40"
        >
          <Check className="h-4 w-4" />
          Save Locally{pinToNow ? ' & Pin to NOW' : ''}
        </button>
      </section>
    </div>
  );
};
