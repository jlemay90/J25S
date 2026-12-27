import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Cloud,
  Copy,
  Layers,
  Mic,
  MicOff,
  Plug,
  Radio,
  Send,
  Smartphone,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import {
  AgentCommandResult,
  AgentSkill,
  AgentSuggestedAction,
  AgentTarget,
  CloudAgentSettings,
  ConnectorItem,
  ConnectSubTab,
  VoiceChatMessage,
} from '../types';
import { GemmaRuntimeStatus } from '../lib/gemmaRuntime';
import { cleanForSpeech, CloudAgentServerStatus } from '../lib/cloudAgent';
import { getLocalCloudApiKey } from '../lib/secrets';
import { copyTextToClipboard, formatTimestamp } from '../lib/format';

interface TalkViewProps {
  messages: VoiceChatMessage[];
  onUpdateMessages: (updater: (prev: VoiceChatMessage[]) => VoiceChatMessage[]) => void;
  gemmaStatus: GemmaRuntimeStatus;
  cloudSettings: CloudAgentSettings;
  cloudServerStatus: CloudAgentServerStatus;
  onUpdateCloudSettings: (next: CloudAgentSettings) => void;
  skills: AgentSkill[];
  connectors: ConnectorItem[];
  isOnline: boolean;
  autoStartVoice?: boolean;
  initialTarget?: AgentTarget;
  prefillPrompt?: string | null;
  onConsumeLaunchFlags: () => void;
  onAskPhoneAgent: (query: string, voiceMode: boolean) => Promise<AgentCommandResult>;
  onAskCloudAgent: (
    query: string,
    voiceMode: boolean,
    previousInteractionId?: string
  ) => Promise<AgentCommandResult>;
  onExecuteAgentAction: (action: AgentSuggestedAction) => void;
  onSaveReplyToCapture: (userPrompt: string, reply: VoiceChatMessage) => void;
  onOpenConnect: (subTab: ConnectSubTab) => void;
  onOpenGemmaDrawer: () => void;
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

export const TalkView: React.FC<TalkViewProps> = ({
  messages,
  onUpdateMessages,
  gemmaStatus,
  cloudSettings,
  cloudServerStatus,
  onUpdateCloudSettings,
  skills,
  connectors,
  isOnline,
  autoStartVoice,
  initialTarget,
  prefillPrompt,
  onConsumeLaunchFlags,
  onAskPhoneAgent,
  onAskCloudAgent,
  onExecuteAgentAction,
  onSaveReplyToCapture,
  onOpenConnect,
  onOpenGemmaDrawer,
  onNotify,
}) => {
  const [target, setTarget] = useState<AgentTarget>(initialTarget ?? cloudSettings.defaultTarget);
  const [inputText, setInputText] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [busyAgents, setBusyAgents] = useState<{ phone: boolean; cloud: boolean }>({
    phone: false,
    cloud: false,
  });
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const finalBufferRef = useRef('');
  const cloudInteractionIdRef = useRef<string | undefined>(undefined);
  const sessionEpochRef = useRef(0);
  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const handsFreeRef = useRef(cloudSettings.handsFreeLoop);
  handsFreeRef.current = cloudSettings.handsFreeLoop;

  const isBusy = busyAgents.phone || busyAgents.cloud;

  const isPhoneEdgeActive =
    gemmaStatus.activeProvider === 'gemma-edge-gpu' ||
    gemmaStatus.activeProvider === 'gemma-loopback' ||
    gemmaStatus.activeProvider === 'chrome-ai';

  const hasLocalCloudKey = Boolean(getLocalCloudApiKey());
  const isCloudReady =
    isOnline &&
    (cloudSettings.provider === 'openai-compatible'
      ? Boolean(cloudSettings.customEndpointUrl.trim())
      : cloudServerStatus.configured || hasLocalCloudKey);

  const activeSkills = useMemo(
    () =>
      skills.filter((s) => {
        if (!s.enabled) return false;
        if (target === 'both') return true;
        return s.targetAgent === target || s.targetAgent === 'both';
      }),
    [skills, target]
  );

  const connectedConnectors = useMemo(
    () => connectors.filter((c) => c.enabled && c.status === 'connected'),
    [connectors]
  );

  const quickPrompts = useMemo(() => {
    const fromSkills: string[] = [];
    for (const s of activeSkills) {
      if (s.triggers[0]) fromSkills.push(s.triggers[0]);
      if (fromSkills.length >= 4) break;
    }
    if (fromSkills.length < 4) {
      const defaults = [
        'Triage my NOW list',
        'Check $14.50 for 5.2 miles 18 min',
        'Punch up my self-checkout comedy bit',
        'Summarize my open priorities for today',
      ];
      for (const d of defaults) {
        if (!fromSkills.includes(d) && fromSkills.length < 4) fromSkills.push(d);
      }
    }
    return fromSkills;
  }, [activeSkills]);

  useEffect(() => {
    if (initialTarget) {
      setTarget(initialTarget);
    }
  }, [initialTarget]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, busyAgents.phone, busyAgents.cloud]);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
    setSpeakingMessageId(null);
  }, []);

  const speakText = useCallback(
    (text: string, messageId?: string, onFinished?: () => void) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        onFinished?.();
        return;
      }
      const clean = cleanForSpeech(text);
      if (!clean) {
        onFinished?.();
        return;
      }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(clean);
      utterance.rate = cloudSettings.voiceRate || 1.05;
      utterance.lang = 'en-US';

      if (cloudSettings.voiceName && cloudSettings.voiceName !== 'auto') {
        const match = window.speechSynthesis
          .getVoices()
          .find((v) => v.name === cloudSettings.voiceName);
        if (match) utterance.voice = match;
      }

      utterance.onstart = () => {
        setIsSpeaking(true);
        setSpeakingMessageId(messageId ?? null);
      };
      utterance.onend = () => {
        setIsSpeaking(false);
        setSpeakingMessageId(null);
        onFinished?.();
      };
      utterance.onerror = () => {
        setIsSpeaking(false);
        setSpeakingMessageId(null);
      };

      window.speechSynthesis.speak(utterance);
    },
    [cloudSettings.voiceName, cloudSettings.voiceRate]
  );

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
    setInterimTranscript('');
  }, []);

  const startListeningRef = useRef<() => void>(() => {});

  const handleSendMessage = useCallback(
    async (rawText: string, overrideTarget?: AgentTarget, initiatedByVoice = false) => {
      const prompt = rawText.trim();
      if (!prompt) return;

      const sendTarget = overrideTarget ?? target;
      const epoch = sessionEpochRef.current;
      stopSpeaking();
      setVoiceError(null);

      const userMsg: VoiceChatMessage = {
        id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        role: 'user',
        agentTarget: sendTarget === 'cloud' ? 'cloud' : 'phone',
        text: prompt,
        providerLabel: initiatedByVoice ? 'Voice' : 'Text',
        timestamp: new Date().toISOString(),
      };

      onUpdateMessages((prev) => [...prev, userMsg].slice(-50));
      setInputText('');

      const runPhone = sendTarget === 'phone' || sendTarget === 'both';
      const runCloud = sendTarget === 'cloud' || sendTarget === 'both';

      setBusyAgents({ phone: runPhone, cloud: runCloud });

      const spokenCandidates: Array<{ id: string; text: string }> = [];

      const tasks: Promise<void>[] = [];

      if (runPhone) {
        tasks.push(
          onAskPhoneAgent(prompt, true)
            .then((res) => {
              if (sessionEpochRef.current !== epoch) return;
              const msg: VoiceChatMessage = {
                id: `phn-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                role: 'assistant',
                agentTarget: 'phone',
                text: res.reply,
                providerLabel: res.providerLabel,
                latencyMs: res.latencyMs,
                skillsApplied: res.skillsApplied,
                connectorsUsed: res.connectorsUsed,
                suggestedActions: res.suggestedActions,
                timestamp: new Date().toISOString(),
              };
              onUpdateMessages((prev) => [...prev, msg].slice(-50));
              spokenCandidates.push({ id: msg.id, text: res.reply });
            })
            .catch((err: unknown) => {
              if (sessionEpochRef.current !== epoch) return;
              const msg: VoiceChatMessage = {
                id: `phn-err-${Date.now()}`,
                role: 'assistant',
                agentTarget: 'phone',
                text: err instanceof Error ? err.message : 'Phone Agent could not respond.',
                providerLabel: 'Phone Agent Error',
                timestamp: new Date().toISOString(),
                error: true,
              };
              onUpdateMessages((prev) => [...prev, msg].slice(-50));
            })
            .finally(() => {
              if (sessionEpochRef.current === epoch) {
                setBusyAgents((prev) => ({ ...prev, phone: false }));
              }
            })
        );
      }

      if (runCloud) {
        tasks.push(
          onAskCloudAgent(prompt, true, cloudInteractionIdRef.current)
            .then((res) => {
              if (sessionEpochRef.current !== epoch) return;
              if (res.interactionId) {
                cloudInteractionIdRef.current = res.interactionId;
              }
              const msg: VoiceChatMessage = {
                id: `cld-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                role: 'assistant',
                agentTarget: 'cloud',
                text: res.reply,
                providerLabel: res.providerLabel,
                latencyMs: res.latencyMs,
                skillsApplied: res.skillsApplied,
                connectorsUsed: res.connectorsUsed,
                suggestedActions: res.suggestedActions,
                timestamp: new Date().toISOString(),
              };
              onUpdateMessages((prev) => [...prev, msg].slice(-50));
              spokenCandidates.push({ id: msg.id, text: res.reply });
            })
            .catch((err: unknown) => {
              if (sessionEpochRef.current !== epoch) return;
              const errMsg =
                err instanceof Error ? err.message : 'Cloud Agent is unavailable right now.';
              const msg: VoiceChatMessage = {
                id: `cld-err-${Date.now()}`,
                role: 'assistant',
                agentTarget: 'cloud',
                text: errMsg,
                providerLabel: 'Cloud Agent Setup Needed',
                suggestedActions: [
                  {
                    type: 'navigate',
                    label: 'Configure Cloud Agent in Connect',
                    payload: { tab: 'connect', connectTab: 'connectors' },
                  },
                ],
                timestamp: new Date().toISOString(),
                error: true,
              };
              onUpdateMessages((prev) => [...prev, msg].slice(-50));
            })
            .finally(() => {
              if (sessionEpochRef.current === epoch) {
                setBusyAgents((prev) => ({ ...prev, cloud: false }));
              }
            })
        );
      }

      await Promise.all(tasks);

      // Speak the reply aloud if autoSpeakReplies is enabled and thread wasn't cleared
      if (
        sessionEpochRef.current === epoch &&
        cloudSettings.autoSpeakReplies &&
        spokenCandidates.length > 0
      ) {
        const primaryToSpeak =
          sendTarget === 'both'
            ? spokenCandidates[spokenCandidates.length - 1]
            : spokenCandidates[0];
        speakText(primaryToSpeak.text, primaryToSpeak.id, () => {
          if (handsFreeRef.current && initiatedByVoice && sessionEpochRef.current === epoch) {
            window.setTimeout(() => startListeningRef.current(), 320);
          }
        });
      }
    },
    [
      target,
      stopSpeaking,
      onUpdateMessages,
      onAskPhoneAgent,
      onAskCloudAgent,
      cloudSettings.autoSpeakReplies,
      speakText,
    ]
  );

  const startListening = useCallback(() => {
    stopSpeaking();
    setVoiceError(null);

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceError(
        'Web Speech recognition is not available in this browser. Type your message below.'
      );
      return;
    }

    stopListening();
    finalBufferRef.current = '';

    try {
      const rec = new SpeechRec();
      rec.continuous = false; // Auto-ends naturally on speech pause for true hands-free "just speak"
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
          finalBufferRef.current = `${finalBufferRef.current} ${finalAdd}`.trim();
        }
        setInterimTranscript(`${finalBufferRef.current} ${interim}`.trim());
      };

      rec.onerror = (ev) => {
        if (ev.error === 'not-allowed') {
          setVoiceError(
            'Microphone access was blocked. Allow mic permission in browser settings and tap the mic again.'
          );
        } else if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
          setVoiceError(`Voice input paused (${ev.error}). Tap mic again or type below.`);
        }
        setIsListening(false);
        setInterimTranscript('');
      };

      rec.onend = () => {
        setIsListening(false);
        const spoken = finalBufferRef.current.trim();
        finalBufferRef.current = '';
        setInterimTranscript('');
        recognitionRef.current = null;
        if (spoken.length > 0) {
          void handleSendMessage(spoken, undefined, true);
        }
      };

      recognitionRef.current = rec;
      rec.start();
      setIsListening(true);
    } catch {
      setVoiceError('Could not start microphone. Tap the mic again or type below.');
      setIsListening(false);
    }
  }, [stopSpeaking, stopListening, handleSendMessage]);

  startListeningRef.current = startListening;

  // Handle deep-link ?tab=talk&voice=1 or "Try in Talk" skill launch
  useEffect(() => {
    if (prefillPrompt) {
      void handleSendMessage(prefillPrompt, initialTarget ?? target, false);
      onConsumeLaunchFlags();
    } else if (autoStartVoice) {
      startListening();
      onConsumeLaunchFlags();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStartVoice, prefillPrompt]);

  // Cleanup speech on unmount
  useEffect(() => {
    return () => {
      stopListening();
      stopSpeaking();
    };
  }, [stopListening, stopSpeaking]);

  const handleSelectTarget = (next: AgentTarget) => {
    setTarget(next);
    onUpdateCloudSettings({ ...cloudSettings, defaultTarget: next });
  };

  const handleClearChat = () => {
    sessionEpochRef.current += 1;
    setBusyAgents({ phone: false, cloud: false });
    stopSpeaking();
    cloudInteractionIdRef.current = undefined;
    onUpdateMessages(() => []);
    onNotify('Cleared voice conversation.');
  };

  const findPrecedingUserPrompt = (idx: number): string => {
    for (let i = idx - 1; i >= 0; i--) {
      if (messages[i]?.role === 'user') return messages[i].text;
    }
    return '';
  };

  return (
    <div className="flex h-[calc(100dvh-10rem)] min-h-[480px] flex-col gap-3 md:h-[calc(100dvh-6.5rem)]">
      {/* Top Bar: Agent Target Switcher + Live Status + Voice Preferences */}
      <section className="shrink-0 space-y-2.5 rounded-2xl border border-[#242C37] bg-[#14181E] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* 3-Way Target Switcher: Phone | Cloud | Both */}
          <div
            role="group"
            aria-label="Choose active agent"
            className="grid flex-1 grid-cols-3 gap-1 rounded-xl border border-[#242C37] bg-[#0B0D10] p-1 sm:max-w-md"
          >
            <button
              type="button"
              aria-pressed={target === 'phone'}
              onClick={() => handleSelectTarget('phone')}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                target === 'phone'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5 shrink-0" />
              <span>Phone</span>
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${
                  target === 'phone'
                    ? 'bg-slate-950'
                    : isPhoneEdgeActive
                      ? 'bg-emerald-400'
                      : 'bg-amber-400'
                }`}
              />
            </button>

            <button
              type="button"
              aria-pressed={target === 'cloud'}
              onClick={() => handleSelectTarget('cloud')}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                target === 'cloud'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Cloud className="h-3.5 w-3.5 shrink-0" />
              <span>Cloud</span>
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${
                  target === 'cloud'
                    ? 'bg-slate-950'
                    : isCloudReady
                      ? 'bg-sky-400'
                      : 'bg-amber-400'
                }`}
              />
            </button>

            <button
              type="button"
              aria-pressed={target === 'both'}
              onClick={() => handleSelectTarget('both')}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                target === 'both'
                  ? 'bg-slate-100 text-slate-950'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Layers className="h-3.5 w-3.5 shrink-0" />
              <span>Both</span>
            </button>
          </div>

          {/* Voice Playback & Loop Controls */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-pressed={cloudSettings.autoSpeakReplies}
              onClick={() => {
                const next = !cloudSettings.autoSpeakReplies;
                if (!next) stopSpeaking();
                onUpdateCloudSettings({ ...cloudSettings, autoSpeakReplies: next });
              }}
              aria-label={cloudSettings.autoSpeakReplies ? 'Mute spoken replies' : 'Speak replies aloud'}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors ${
                cloudSettings.autoSpeakReplies
                  ? 'border-sky-500/40 bg-sky-500/12 text-sky-200'
                  : 'border-[#242C37] bg-[#0B0D10] text-slate-400 hover:text-slate-200'
              }`}
            >
              {cloudSettings.autoSpeakReplies ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">
                {cloudSettings.autoSpeakReplies ? 'Voice On' : 'Muted'}
              </span>
            </button>

            <button
              type="button"
              aria-pressed={cloudSettings.handsFreeLoop}
              onClick={() => {
                const next = !cloudSettings.handsFreeLoop;
                onUpdateCloudSettings({
                  ...cloudSettings,
                  handsFreeLoop: next,
                  autoSpeakReplies: next ? true : cloudSettings.autoSpeakReplies,
                });
                onNotify(
                  next
                    ? 'Hands-free loop ON: mic will re-open automatically after each reply.'
                    : 'Hands-free loop OFF.'
                );
              }}
              aria-label="Toggle hands-free continuous conversation loop"
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors ${
                cloudSettings.handsFreeLoop
                  ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
                  : 'border-[#242C37] bg-[#0B0D10] text-slate-400 hover:text-slate-200'
              }`}
            >
              <Radio className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Hands-Free</span>
            </button>

            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleClearChat}
                aria-label="Clear conversation"
                className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-[#242C37] bg-[#0B0D10] text-slate-400 hover:border-red-500/40 hover:text-red-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Live Runtime + Active Skills + Connectors Context Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#242C37]/70 pt-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenGemmaDrawer}
              className="inline-flex min-h-[28px] items-center gap-1.5 rounded-lg border border-[#242C37] bg-[#0B0D10] px-2.5 font-mono text-slate-300 hover:border-emerald-500/40"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isPhoneEdgeActive ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              Phone: {gemmaStatus.badgeText}
            </button>

            <button
              type="button"
              onClick={() => onOpenConnect('connectors')}
              className="inline-flex min-h-[28px] items-center gap-1.5 rounded-lg border border-[#242C37] bg-[#0B0D10] px-2.5 font-mono text-slate-300 hover:border-sky-500/40"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isCloudReady ? 'bg-sky-400' : 'bg-amber-400'
                }`}
              />
              Cloud:{' '}
              {isCloudReady
                ? cloudSettings.model
                : !isOnline
                  ? 'Offline'
                  : 'Add Key in Connect'}
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onOpenConnect('skills')}
              className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-[#242C37] bg-[#1B2129] px-2.5 font-medium text-sky-300 hover:border-sky-500/50"
            >
              <Wand2 className="h-3 w-3" />
              <span>{activeSkills.length} Skills</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenConnect('connectors')}
              className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-[#242C37] bg-[#1B2129] px-2.5 font-medium text-emerald-300 hover:border-emerald-500/50"
            >
              <Plug className="h-3 w-3" />
              <span>{connectedConnectors.length} Connected</span>
            </button>
          </div>
        </div>
      </section>

      {/* Main Conversational Stage */}
      <section
        aria-label="Agent conversation"
        className="flex-1 overflow-y-auto rounded-2xl border border-[#242C37] bg-[#14181E] p-4"
      >
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center py-6 text-center">
            {/* Hero Voice Orb */}
            <button
              type="button"
              onClick={isListening ? stopListening : startListening}
              aria-label={isListening ? 'Stop listening' : 'Tap to speak to your agent'}
              className={`group relative flex h-28 w-28 items-center justify-center rounded-full border-2 transition-all active:scale-95 ${
                isListening
                  ? 'border-red-400 bg-red-500/20 text-red-200 shadow-[0_0_40px_rgba(239,68,68,0.28)]'
                  : target === 'cloud'
                    ? 'border-sky-400/70 bg-sky-500/12 text-sky-200 hover:border-sky-400 hover:bg-sky-500/20'
                    : 'border-emerald-400/70 bg-emerald-500/12 text-emerald-200 hover:border-emerald-400 hover:bg-emerald-500/20'
              }`}
            >
              {isListening && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-3 animate-ping rounded-full border border-red-400/40"
                />
              )}
              {isListening ? (
                <MicOff className="h-10 w-10" />
              ) : (
                <Mic className="h-10 w-10 transition-transform group-hover:scale-105" />
              )}
            </button>

            <h1 className="mt-5 text-lg font-semibold tracking-tight text-slate-100">
              {isListening
                ? 'Listening — speak naturally...'
                : target === 'phone'
                  ? 'Speak to Phone Agent'
                  : target === 'cloud'
                    ? 'Speak to Cloud Agent'
                    : 'Speak to Phone + Cloud Agents'}
            </h1>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-400">
              {isListening
                ? interimTranscript || 'Pause when finished to send automatically.'
                : target === 'phone'
                  ? 'Private on-device Gemma / Local Rules with your NOW cards, DoorDash thresholds, and active phone skills.'
                  : target === 'cloud'
                    ? `Cloud reasoning (${cloudSettings.model}) with your enabled skills, NOW priorities, and connected tools.`
                    : 'Sends your spoken prompt to both your on-device Phone Agent and your Cloud Agent side-by-side.'}
            </p>

            {/* Quick Tap-to-Ask Skill Prompts */}
            <div className="mt-5 flex max-w-xl flex-wrap justify-center gap-2">
              {quickPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void handleSendMessage(prompt, undefined, false)}
                  className="min-h-[38px] rounded-xl border border-[#242C37] bg-[#0B0D10] px-3.5 text-xs font-medium text-slate-300 transition-colors hover:border-sky-500/50 hover:text-slate-100"
                >
                  &ldquo;{prompt}&rdquo;
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-3.5">
            {messages.map((msg, idx) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-tr-sm border border-sky-500/35 bg-sky-500/15 px-4 py-3 text-sm text-slate-100 sm:max-w-[75%]">
                      <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                      <p className="mt-1 text-right font-mono text-[10px] text-sky-200/70">
                        {msg.providerLabel} · {formatTimestamp(msg.timestamp)}
                      </p>
                    </div>
                  </div>
                );
              }

              const isCloudMsg = msg.agentTarget === 'cloud';
              const isThisSpeaking = isSpeaking && speakingMessageId === msg.id;
              const prevPrompt = findPrecedingUserPrompt(idx);

              return (
                <article
                  key={msg.id}
                  className={`max-w-[92%] rounded-2xl rounded-tl-sm border p-3.5 sm:max-w-[82%] ${
                    msg.error
                      ? 'border-amber-500/40 bg-amber-500/10'
                      : isCloudMsg
                        ? 'border-sky-500/30 bg-[#0B0D10]'
                        : 'border-emerald-500/30 bg-[#0B0D10]'
                  }`}
                >
                  {/* Agent Header */}
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {isCloudMsg ? (
                        <Cloud className="h-3.5 w-3.5 text-sky-400" />
                      ) : (
                        <Smartphone className="h-3.5 w-3.5 text-emerald-400" />
                      )}
                      <span
                        className={`font-mono text-[11px] font-semibold ${
                          msg.error
                            ? 'text-amber-300'
                            : isCloudMsg
                              ? 'text-sky-300'
                              : 'text-emerald-300'
                        }`}
                      >
                        {msg.providerLabel}
                      </span>
                      {typeof msg.latencyMs === 'number' && (
                        <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                          · {msg.latencyMs}ms
                        </span>
                      )}
                    </div>

                    {/* Message Action Icons */}
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={isThisSpeaking ? 'Stop reading reply' : 'Read reply aloud'}
                        onClick={() =>
                          isThisSpeaking ? stopSpeaking() : speakText(msg.text, msg.id)
                        }
                        className={`flex min-h-[30px] min-w-[30px] items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-[#1B2129] hover:text-slate-100 ${
                          isThisSpeaking ? 'bg-sky-500/20 text-sky-300' : ''
                        }`}
                      >
                        {isThisSpeaking ? (
                          <Square className="h-3 w-3" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        aria-label="Copy reply"
                        onClick={async () => {
                          const ok = await copyTextToClipboard(msg.text);
                          if (ok) {
                            setCopiedId(msg.id);
                            setTimeout(() => setCopiedId((p) => (p === msg.id ? null : p)), 1600);
                          }
                        }}
                        className="flex min-h-[30px] min-w-[30px] items-center justify-center rounded-lg text-slate-400 hover:bg-[#1B2129] hover:text-slate-100"
                      >
                        {copiedId === msg.id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>

                      {!msg.error && (
                        <button
                          type="button"
                          aria-label="Save reply as capture"
                          onClick={() => onSaveReplyToCapture(prevPrompt, msg)}
                          className="flex min-h-[30px] min-w-[30px] items-center justify-center rounded-lg text-slate-400 hover:bg-[#1B2129] hover:text-emerald-300"
                        >
                          <BookmarkPlus className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Reply Body */}
                  <p className="whitespace-pre-line text-sm leading-relaxed text-slate-100">
                    {msg.text}
                  </p>

                  {/* Active Skills Applied */}
                  {msg.skillsApplied && msg.skillsApplied.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[10px] text-slate-500">Skills:</span>
                      {msg.skillsApplied.slice(0, 4).map((name) => (
                        <span
                          key={name}
                          className="rounded-md border border-[#242C37] bg-[#14181E] px-1.5 py-0.5 font-mono text-[10px] text-slate-400"
                        >
                          {name}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Suggested Action Buttons + Cross-Agent Escalation */}
                  <div className="mt-3 flex flex-wrap gap-1.5 border-t border-[#242C37]/70 pt-2.5">
                    {msg.suggestedActions?.map((act, aIdx) => (
                      <button
                        key={aIdx}
                        type="button"
                        onClick={() => onExecuteAgentAction(act)}
                        className="min-h-[34px] rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 text-xs font-medium text-sky-200 transition-colors hover:bg-sky-500/20"
                      >
                        {act.label}
                      </button>
                    ))}
                    {prevPrompt && !isBusy && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleSendMessage(prevPrompt, isCloudMsg ? 'phone' : 'cloud', false)
                        }
                        className="min-h-[34px] rounded-lg border border-[#242C37] bg-[#14181E] px-2.5 text-xs font-medium text-slate-300 hover:border-slate-500 hover:text-slate-100"
                      >
                        {isCloudMsg ? 'Ask Phone Agent too' : 'Ask Cloud Agent too'}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}

            {/* Live Thinking Indicators */}
            {(busyAgents.phone || busyAgents.cloud) && (
              <div className="flex flex-wrap gap-2">
                {busyAgents.phone && (
                  <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-[#0B0D10] px-3 py-2 text-xs text-emerald-300">
                    <Sparkles className="h-3.5 w-3.5 animate-spin" />
                    Phone Agent thinking...
                  </div>
                )}
                {busyAgents.cloud && (
                  <div className="inline-flex items-center gap-2 rounded-xl border border-sky-500/30 bg-[#0B0D10] px-3 py-2 text-xs text-sky-300">
                    <Sparkles className="h-3.5 w-3.5 animate-spin" />
                    Cloud Agent ({cloudSettings.model}) thinking...
                  </div>
                )}
              </div>
            )}
            <div ref={feedEndRef} />
          </div>
        )}
      </section>

      {/* Bottom Sticky Voice & Text Dock */}
      <section className="shrink-0 space-y-2 rounded-2xl border border-[#242C37] bg-[#14181E] p-3">
        {voiceError && (
          <p
            role="alert"
            className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
          >
            {voiceError}
          </p>
        )}

        {(isListening || isSpeaking) && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center justify-between gap-2 rounded-xl border border-[#242C37] bg-[#0B0D10] px-3 py-2 text-xs"
          >
            <div className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden="true"
                className={`h-2 w-2 shrink-0 rounded-full ${
                  isListening ? 'animate-pulse bg-red-400' : 'animate-pulse bg-sky-400'
                }`}
              />
              <span className="truncate text-slate-200">
                {isListening
                  ? interimTranscript || 'Listening… pause to send automatically'
                  : 'Speaking reply aloud…'}
              </span>
            </div>
            {isSpeaking && (
              <button
                type="button"
                onClick={stopSpeaking}
                className="min-h-[28px] shrink-0 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25"
              >
                Stop Voice
              </button>
            )}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!inputText.trim() || isBusy) return;
            void handleSendMessage(inputText, undefined, false);
          }}
          className="flex items-center gap-2"
        >
          {/* Prominent Push/Tap-to-Speak Microphone Button */}
          <button
            type="button"
            onClick={isListening ? stopListening : startListening}
            aria-label={isListening ? 'Stop voice input' : 'Start speaking to agent'}
            className={`flex min-h-[50px] min-w-[50px] shrink-0 items-center justify-center rounded-xl transition-all active:scale-95 ${
              isListening
                ? 'bg-red-500 text-white shadow-lg shadow-red-500/25'
                : target === 'cloud'
                  ? 'bg-sky-500 text-slate-950 hover:bg-sky-400'
                  : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
            }`}
          >
            {isListening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
          </button>

          <label htmlFor="talk-text-input" className="visually-hidden">
            Message your agent
          </label>
          <input
            id="talk-text-input"
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={
              target === 'phone'
                ? 'Tap mic to speak or type to Phone Agent...'
                : target === 'cloud'
                  ? 'Tap mic to speak or type to Cloud Agent...'
                  : 'Speak or type to both Phone & Cloud agents...'
            }
            className="min-h-[50px] min-w-0 flex-1 rounded-xl border border-[#242C37] bg-[#0B0D10] px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
          />

          <button
            type="submit"
            disabled={!inputText.trim() || isBusy}
            aria-label="Send message"
            className="flex min-h-[50px] min-w-[50px] shrink-0 items-center justify-center rounded-xl border border-[#242C37] bg-[#1B2129] text-slate-100 transition-colors hover:border-sky-500/50 hover:text-sky-300 disabled:opacity-40"
          >
            {isBusy ? <Sparkles className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </form>
      </section>
    </div>
  );
};
