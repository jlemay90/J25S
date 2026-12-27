import {
  AgentCommandResult,
  AgentSkill,
  AgentSuggestedAction,
  AiProviderId,
  CaptureItem,
  CategoryTag,
  ComedyPunchup,
  ConnectorItem,
  DoorDashSettings,
  GemmaRuntimeSettings,
  PortableBackendsConfig,
} from '../types';
import { getLocalGemmaModelBlob } from './storage';

// Ambient declarations for Chrome Built-In Prompt API (LanguageModel & legacy window.ai)
interface ChromeLanguageModelSession {
  prompt: (input: string) => Promise<string>;
  promptStreaming?: (input: string) => AsyncIterable<string>;
  destroy?: () => void;
}

interface ChromeLanguageModelGlobal {
  availability?: () => Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>;
  capabilities?: () => Promise<{ available: 'readily' | 'after-download' | 'no' }>;
  create: (options?: {
    systemPrompt?: string;
    initialPrompts?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  }) => Promise<ChromeLanguageModelSession>;
}

declare global {
  interface Window {
    LanguageModel?: ChromeLanguageModelGlobal;
    ai?: {
      languageModel?: ChromeLanguageModelGlobal;
    };
  }
}

export interface GemmaRuntimeStatus {
  activeProvider: AiProviderId;
  badgeText: string;
  detailText: string;
  webGpuSupported: boolean;
  chromeAiAvailable: boolean;
  gpuModelLoaded: boolean;
  gpuModelName: string | null;
  loopbackConnected: boolean;
  loopbackModelName: string | null;
  isBusy: boolean;
  loadProgress: number | null;
  lastError: string | null;
}

interface MediaPipeLlmInstance {
  generateResponse: (
    prompt: string,
    progressListener?: (partialResult: string, done: boolean) => void
  ) => Promise<string>;
  close?: () => void;
}

// ============================================================================
// Gemma Instruction Template Helper (<start_of_turn> format for Gemma 2 / 3)
// ============================================================================
export function formatGemmaTurnPrompt(systemInstruction: string, userInput: string): string {
  return `<start_of_turn>user\n${systemInstruction.trim()}\n\n${userInput.trim()}<end_of_turn>\n<start_of_turn>model\n`;
}

// Gemma 4 has its own system/user/model delimiters, unlike Gemma 1–3.
export function formatGemma4Prompt(systemInstruction:string,userInput:string,thinking=false):string {
  return `<|turn>system\n${thinking ? '<|think|>\n' : ''}${systemInstruction.trim()}<turn|>\n<|turn>user\n${userInput.trim()}<turn|>\n<|turn>model\n`;
}

// Model thought channels must never be treated as public answers. Tool calls never execute here.
export function gemma4PublicAnswer(raw:string):string {
  if(raw.includes('<|tool_call>'))return 'The model requested a tool action, but none was executed.';
  let s=raw;
  while(s.includes('<|channel>thought')) {
    const a=s.indexOf('<|channel>thought');const b=s.indexOf('<channel|>',a);
    if(b<0)return s.slice(0,a).replaceAll('<|turn>model','').trim();
    s=s.slice(0,a)+s.slice(b+'<channel|>'.length);
  }
  return s.replaceAll('<|turn>model','').replaceAll('<|turn>user','')
    .replaceAll('<|turn>system','').replaceAll('<turn|>','')
    .replaceAll('<|think|>','').replaceAll('<|channel>','')
    .replaceAll('<channel|>','').trim();
}

// Strict loopback validation: guarantees zero external cloud traffic
export function isLoopbackUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '[::1]')
    );
  } catch {
    return false;
  }
}

// ============================================================================
// Singleton Gemma Edge Engine Controller
// ============================================================================
class GemmaEdgeController {
  private mpInstance: MediaPipeLlmInstance | null = null;
  private mpModelUrl: string | null = null;
  private mpModelName: string | null = null;
  private chromeSession: ChromeLanguageModelSession | null = null;
  private loopbackOk = false;
  private loopbackModel: string | null = null;
  private chromeAvailable = false;

  public isWebGpuSupported(): boolean {
    return typeof navigator !== 'undefined' && 'gpu' in navigator;
  }

  public isGpuLoaded(): boolean {
    return this.mpInstance !== null;
  }

  public getGpuModelName(): string | null {
    return this.mpModelName;
  }

  public async probeCapabilities(settings: GemmaRuntimeSettings): Promise<GemmaRuntimeStatus> {
    const webGpuSupported = this.isWebGpuSupported();

    // 1. Check Chrome Built-in Prompt API (LanguageModel / window.ai)
    // Only mark available when already downloaded & ready so auto mode never blocks on a multi-GB download
    let chromeAiAvailable = false;
    try {
      const lm = window.LanguageModel ?? window.ai?.languageModel;
      if (lm) {
        if (typeof lm.availability === 'function') {
          const avail = await lm.availability();
          chromeAiAvailable = avail === 'available';
        } else if (typeof lm.capabilities === 'function') {
          const cap = await lm.capabilities();
          chromeAiAvailable = cap.available === 'readily';
        }
      }
    } catch {
      chromeAiAvailable = false;
    }
    this.chromeAvailable = chromeAiAvailable;

    // Determine effective provider
    const provider = this.resolveActiveProvider(settings);
    return {
      activeProvider: provider,
      badgeText: this.getBadgeText(provider),
      detailText: this.getDetailText(provider, settings),
      webGpuSupported,
      chromeAiAvailable,
      gpuModelLoaded: this.mpInstance !== null,
      gpuModelName: this.mpModelName,
      loopbackConnected: this.loopbackOk,
      loopbackModelName: this.loopbackModel,
      isBusy: false,
      loadProgress: null,
      lastError: null,
    };
  }

  public resolveActiveProvider(settings: GemmaRuntimeSettings): AiProviderId {
    if (settings.preferredProvider === 'local-rules') return 'local-rules';
    if (settings.preferredProvider === 'edge-gallery') return 'edge-gallery';
    if (settings.preferredProvider === 'gemma-edge-gpu' && this.mpInstance) return 'gemma-edge-gpu';
    if (settings.preferredProvider === 'gemma-loopback' && this.loopbackOk) return 'gemma-loopback';
    if (settings.preferredProvider === 'chrome-ai' && this.chromeAvailable) return 'chrome-ai';

    // Auto priority: Mounted WebGPU Gemma -> Localhost Phone Gemma -> Chrome On-Device AI -> Local Rules
    if (this.mpInstance) return 'gemma-edge-gpu';
    if (this.loopbackOk) return 'gemma-loopback';
    if (this.chromeAvailable) return 'chrome-ai';
    return 'local-rules';
  }

  public getBadgeText(provider: AiProviderId): string {
    switch (provider) {
      case 'gemma-edge-gpu':
        return 'Gemma Edge WebGPU: Active';
      case 'gemma-loopback':
        return 'Phone Gemma Loopback: Active';
      case 'chrome-ai':
        return 'On-Phone AI: Active';
      case 'edge-gallery':
        return 'AI Edge Gallery Bridge';
      case 'gemini-cloud':
        return 'Gemini Cloud Agent';
      case 'cloud-custom':
        return 'Custom Cloud Agent';
      case 'local-rules':
      default:
        return 'Local Rules Mode';
    }
  }

  public getDetailText(provider: AiProviderId, settings: GemmaRuntimeSettings): string {
    switch (provider) {
      case 'gemma-edge-gpu':
        return `Running ${this.mpModelName ?? 'Gemma'} locally on Adreno/WebGPU`;
      case 'gemma-loopback':
        return `Connected to ${settings.loopbackUrl} (${settings.loopbackModel})`;
      case 'chrome-ai':
        return 'Chrome built-in on-device Prompt API (Gemini Nano)';
      case 'edge-gallery':
        return 'Formats Gemma <start_of_turn> prompts for Google AI Edge Gallery app';
      case 'gemini-cloud':
        return 'Google Gemini Cloud Interactions API';
      case 'cloud-custom':
        return 'User-configured OpenAI-compatible Cloud Agent';
      case 'local-rules':
      default:
        return 'Instant offline deterministic engine (0 MB GPU RAM)';
    }
  }

  // Boot locally cached Gemma .task / .bin weights onto WebGPU via @mediapipe/tasks-genai
  public async bootCachedGemmaWebGpu(
    settings: GemmaRuntimeSettings,
    onProgress?: (pct: number, stage: string) => void
  ): Promise<{ modelName: string }> {
    if (!this.isWebGpuSupported()) {
      throw new Error('WebGPU is not enabled in this browser. Use Android Chrome 121+ or Local Rules Mode.');
    }

    onProgress?.(10, 'Reading cached Gemma weights from OPFS...');
    const cached = await getLocalGemmaModelBlob(settings.cachedModelName);
    if (!cached) {
      throw new Error('No local Gemma .task or .bin file mounted yet. Select a model file from your phone first.');
    }

    this.unloadGpuModel();
    onProgress?.(35, 'Loading MediaPipe GenAI WebAssembly runtime...');

    const { FilesetResolver, LlmInference } = await import('@mediapipe/tasks-genai');
    const genaiFileset = await FilesetResolver.forGenAiTasks(settings.wasmPath);

    onProgress?.(65, `Compiling ${cached.fileName} onto WebGPU...`);
    const blobUrl = URL.createObjectURL(cached.blob);
    this.mpModelUrl = blobUrl;

    try {
      const instance = await LlmInference.createFromOptions(genaiFileset, {
        baseOptions: {
          modelAssetPath: blobUrl,
        },
        maxTokens: settings.maxTokens,
        topK: 40,
        temperature: settings.temperature,
        randomSeed: 42,
      });
      this.mpInstance = instance as unknown as MediaPipeLlmInstance;
      this.mpModelName = cached.fileName;
      onProgress?.(100, 'Gemma Edge WebGPU ready');
      return { modelName: cached.fileName };
    } catch (err) {
      this.unloadGpuModel();
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(
        `WebGPU failed to boot ${cached.fileName}: ${msg}. Ensure the file is a WebGPU-compatible MediaPipe Gemma .task/.bin bundle.`
      );
    }
  }

  public unloadGpuModel(): void {
    if (this.mpInstance) {
      try {
        this.mpInstance.close?.();
      } catch {
        // ignore cleanup error
      }
      this.mpInstance = null;
      this.mpModelName = null;
    }
    if (this.mpModelUrl) {
      URL.revokeObjectURL(this.mpModelUrl);
      this.mpModelUrl = null;
    }
  }

  // Probe 127.0.0.1 local Gemma server (Ollama / Termux llama.cpp / LiteRT loopback)
  public async testLoopbackConnection(settings: GemmaRuntimeSettings): Promise<{
    ok: boolean;
    message: string;
    detectedModels: string[];
  }> {
    if (!isLoopbackUrl(settings.loopbackUrl)) {
      this.loopbackOk = false;
      return {
        ok: false,
        message: 'Blocked: Only 127.0.0.1 or localhost URLs are permitted (zero-cloud constraint).',
        detectedModels: [],
      };
    }

    const base = settings.loopbackUrl.replace(/\/+$/, '');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);

    try {
      // Try Ollama tags endpoint first
      const res = await fetch(`${base}/api/tags`, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const data = (await res.json()) as { models?: Array<{ name: string }> };
        const names = (data.models ?? []).map((m) => m.name);
        this.loopbackOk = true;
        this.loopbackModel = settings.loopbackModel || names[0] || 'gemma3:4b';
        return {
          ok: true,
          message: `Connected to local Gemma server (${names.length} model${names.length === 1 ? '' : 's'} detected).`,
          detectedModels: names,
        };
      }
    } catch {
      clearTimeout(timer);
    }

    // Try OpenAI-compatible /v1/models on 127.0.0.1 (Termux llama.cpp / LiteRT local server)
    const controller2 = new AbortController();
    const timer2 = setTimeout(() => controller2.abort(), 3000);
    try {
      const res2 = await fetch(`${base}/v1/models`, { signal: controller2.signal });
      clearTimeout(timer2);
      if (res2.ok) {
        const data2 = (await res2.json()) as { data?: Array<{ id: string }> };
        const names = (data2.data ?? []).map((m) => m.id);
        this.loopbackOk = true;
        this.loopbackModel = settings.loopbackModel || names[0] || 'gemma';
        return {
          ok: true,
          message: `Connected to local loopback OpenAI-compatible server (${this.loopbackModel}).`,
          detectedModels: names,
        };
      }
    } catch {
      clearTimeout(timer2);
    }

    this.loopbackOk = false;
    this.loopbackModel = null;
    return {
      ok: false,
      message: `No local Gemma server responding at ${base}. Start Termux/Ollama locally or use WebGPU / Local Rules Mode.`,
      detectedModels: [],
    };
  }

  public disconnectLoopback(): void {
    this.loopbackOk = false;
    this.loopbackModel = null;
  }

  // Core raw completion runner across active on-phone providers
  public async generateRaw(
    systemInstruction: string,
    userPrompt: string,
    settings: GemmaRuntimeSettings,
    onStream?: (partial: string) => void
  ): Promise<{ text: string; provider: AiProviderId } | null> {
    const provider = this.resolveActiveProvider(settings);

    if (provider === 'gemma-edge-gpu' && this.mpInstance) {
      const isGemma4=/gemma[-_]?4/i.test(this.mpModelName ?? '');
      const gemmaPrompt=isGemma4
        ? formatGemma4Prompt(systemInstruction,userPrompt,settings.thinkingEnabled)
        : formatGemmaTurnPrompt(systemInstruction,userPrompt);
      let acc='';
      try {
        const result=await this.mpInstance.generateResponse(gemmaPrompt,(partial)=>{
          acc+=partial;
          const publicText=isGemma4?gemma4PublicAnswer(acc):acc;
          if(publicText)onStream?.(publicText);
        });
        const text=isGemma4?gemma4PublicAnswer(result||acc):(result||acc).trim();
        return text ? {text,provider:'gemma-edge-gpu'} : null;
      } catch {
        this.unloadGpuModel();
        return null;
      }
    }

    if (provider === 'gemma-loopback' && this.loopbackOk && isLoopbackUrl(settings.loopbackUrl)) {
      const base = settings.loopbackUrl.replace(/\/+$/, '');
      try {
        const res = await fetch(`${base}/api/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: settings.loopbackModel,
            system: systemInstruction,
            prompt: userPrompt,
            stream: false,
            options: { temperature: settings.temperature, num_predict: settings.maxTokens },
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { response?: string };
          if (data.response) {
            onStream?.(data.response);
            return { text: data.response.trim(), provider: 'gemma-loopback' };
          }
        }
      } catch {
        // Fallback to OpenAI-compatible loopback
        try {
          const res2 = await fetch(`${base}/v1/chat/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: settings.loopbackModel,
              messages: [
                { role: 'system', content: systemInstruction },
                { role: 'user', content: userPrompt },
              ],
              temperature: settings.temperature,
              max_tokens: settings.maxTokens,
            }),
          });
          if (res2.ok) {
            const data2 = (await res2.json()) as {
              choices?: Array<{ message?: { content?: string } }>;
            };
            const content = data2.choices?.[0]?.message?.content;
            if (content) {
              onStream?.(content);
              return { text: content.trim(), provider: 'gemma-loopback' };
            }
          }
        } catch {
          this.loopbackOk = false;
        }
      }
    }

    if (provider === 'chrome-ai') {
      try {
        const lm = window.LanguageModel ?? window.ai?.languageModel;
        if (lm) {
          const runWithTimeout = async () => {
            this.chromeSession?.destroy?.();
            this.chromeSession = await lm.create({
              initialPrompts: [{ role: 'system', content: systemInstruction }],
              systemPrompt: systemInstruction,
            });
            return this.chromeSession.prompt(userPrompt);
          };
          const out = await Promise.race([
            runWithTimeout(),
            new Promise<string>((_, reject) =>
              window.setTimeout(() => reject(new Error('Chrome AI timeout')), 20_000)
            ),
          ]);
          onStream?.(out);
          return { text: out.trim(), provider: 'chrome-ai' };
        }
      } catch {
        this.chromeSession?.destroy?.();
        this.chromeSession = null;
      }
    }

    return null;
  }
}

export const gemmaEngine = new GemmaEdgeController();

// ============================================================================
// Deterministic Local Rules Helpers (100% Offline, Instant, Zero-Error)
// ============================================================================

const FILLER_REGEX =
  /\b(um+|uh+|er+|ah+|you know|i mean|like,|sort of|kind of|basically|literally|actually,|so yeah|anyway,)\b/gi;

const CATEGORY_KEYWORDS: Record<CategoryTag, string[]> = {
  DoorDash: [
    'doordash', 'dash', 'dasher', 'order', 'payout', 'miles', 'mile', 'tip', 'gas',
    'delivery', 'restaurant', 'pickup', 'dropoff', 'hourly', 'peak pay', 'zone', 'shift', 'driver',
  ],
  Comedy: [
    'comedy', 'joke', 'bit', 'premise', 'punchline', 'set', 'open mic', 'stage', 'crowd',
    'laugh', 'club', 'tag', 'callback', 'closer', 'opener', 'standup', 'stand-up', 'heckler',
  ],
  Tech: [
    'code', 'api', 'pwa', 'macrodroid', 'android', 'gemma', 'webgpu', 'json', 'script',
    'server', 'bug', 'deploy', 'chrome', 'indexeddb', 'opfs', 'app', 'webhook', 'prompt', 'git',
  ],
  Handoff: [
    'handoff', 'chatgpt', 'gemini', 'manus', 'claude', 'export', 'summary', 'brief',
    'delegate', 'context', 'sync', 'snapshot', 'command os', 'agent',
  ],
  Now: [
    'urgent', 'today', 'asap', 'now', 'immediately', 'tonight', 'deadline', 'must',
    'call', 'pay', 'fix', 'remember', 'dont forget', "don't forget", 'priority', 'first',
  ],
  Idea: [
    'idea', 'maybe', 'concept', 'brainstorm', 'what if', 'someday', 'project', 'explore',
    'sketch', 'think about', 'business', 'experiment',
  ],
};

export function classifyTagDeterministic(text: string): CategoryTag {
  const lower = text.toLowerCase();
  // Explicit hashtag wins immediately
  const explicitMatch = lower.match(/#(now|idea|comedy|doordash|tech|handoff)\b/);
  if (explicitMatch) {
    const map: Record<string, CategoryTag> = {
      now: 'Now',
      idea: 'Idea',
      comedy: 'Comedy',
      doordash: 'DoorDash',
      tech: 'Tech',
      handoff: 'Handoff',
    };
    return map[explicitMatch[1]];
  }

  let bestCat: CategoryTag = 'Idea';
  let bestScore = 0;

  for (const [cat, words] of Object.entries(CATEGORY_KEYWORDS) as Array<[CategoryTag, string[]]>) {
    let score = 0;
    for (const w of words) {
      if (lower.includes(w)) {
        score += w.includes(' ') ? 2.5 : 1.5;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestCat = cat;
    }
  }

  return bestScore > 0 ? bestCat : 'Now';
}

export function cleanTranscriptDeterministic(raw: string): {
  title: string;
  cleanedBullets: string[];
  suggestedTag: CategoryTag;
} {
  const sanitized = raw
    .replace(FILLER_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!sanitized) {
    return {
      title: 'Quick Note',
      cleanedBullets: [],
      suggestedTag: 'Now',
    };
  }

  const suggestedTag = classifyTagDeterministic(raw);

  // Split by newlines, sentence punctuation, or conjunction pivots without regex lookbehind
  const normalizedBreaks = sanitized
    .replace(/([.!?])\s+/g, '$1\n')
    .replace(/\s+(?:and then|also|plus)\s+/gi, '\n');

  const rawSegments = normalizedBreaks
    .split(/\n+/)
    .map((s) => s.replace(/^[-•*]\s*/, '').replace(/#(now|idea|comedy|doordash|tech|handoff)\b/gi, '').trim())
    .filter((s) => s.length > 2);

  const cleanedBullets = (rawSegments.length > 0 ? rawSegments : [sanitized])
    .slice(0, 6)
    .map((seg) => {
      const capped = seg.charAt(0).toUpperCase() + seg.slice(1);
      return capped.replace(/[,\s]+$/, '');
    });

  // Build crisp 5–8 word title from first meaningful clause
  const firstClause = cleanedBullets[0] || sanitized;
  const words = firstClause
    .replace(/^(need to|have to|i need to|gotta|remember to|note to self:?)\s+/i, '')
    .split(/\s+/)
    .filter(Boolean);
  const titleCore = words.slice(0, 8).join(' ').replace(/[.?!,:;]+$/, '');
  const title =
    titleCore.length > 0
      ? titleCore.charAt(0).toUpperCase() + titleCore.slice(1)
      : 'Quick Capture';

  return { title, cleanedBullets, suggestedTag };
}

export function tightenComedyDeterministic(raw: string): ComedyPunchup {
  const cleaned = raw.replace(FILLER_REGEX, ' ').replace(/\s+/g, ' ').trim();
  const sentences = cleaned
    .replace(/([.!?])\s+/g, '$1\n')
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const corePremise = (sentences[0] || cleaned || 'Everyday absurdity on stage')
    .replace(/^(so i noticed|have you ever noticed|it is crazy how|funny thing about)\s+/i, '')
    .replace(/[.!?]+$/, '');

  const setup = `${corePremise.charAt(0).toUpperCase() + corePremise.slice(1)} — which sounds normal until you're actually living through it.`;

  const extraBeats = sentences.slice(1, 3).map((s) => s.replace(/[.!?]+$/, '') + '.');
  const tags: string[] = [
    ...extraBeats,
    `Act-out beat: Pause 1.5s right after "${corePremise.split(' ').slice(-4).join(' ')}" and deliver the deadpan reaction.`,
    `Escalation tag: Double down on the worst-case version of "${corePremise.split(' ').slice(0, 5).join(' ')}" as if it were a luxury service.`,
    `Button / Closer: Flip the premise back onto yourself in 6 words or fewer to land the applause break.`,
  ].slice(0, 3);

  return {
    setup,
    tags,
    callbackIdea: `Drop a 3-word callback to "${corePremise.split(' ').slice(0, 3).join(' ')}" right before your final closer.`,
  };
}

// ============================================================================
// High-Level Gemma Agent Operations (Local Model First -> Local Rules Fallback)
// ============================================================================

export async function runCaptureCleanupAgent(
  rawText: string,
  settings: GemmaRuntimeSettings,
  onStream?: (partial: string) => void
): Promise<{
  title: string;
  cleanedBullets: string[];
  suggestedTag: CategoryTag;
  provider: AiProviderId;
}> {
  const fallback = cleanTranscriptDeterministic(rawText);

  const system =
    'You are J Phone Agent running locally on-device. Clean raw voice notes into concise JSON only: {"title":"max 7 words","category":"Now|Idea|Comedy|DoorDash|Tech|Handoff","bullets":["short bullet 1","short bullet 2"]}. No markdown fences.';
  const raw = await gemmaEngine.generateRaw(system, `Raw voice note:\n${rawText}`, settings, onStream);

  if (raw) {
    try {
      const jsonMatch = raw.text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as {
          title?: string;
          category?: string;
          bullets?: string[];
        };
        const validCats: CategoryTag[] = ['Now', 'Idea', 'Comedy', 'DoorDash', 'Tech', 'Handoff'];
        const matchedCat = validCats.find(
          (c) => c.toLowerCase() === String(parsed.category ?? '').replace(/^#/, '').toLowerCase()
        );
        return {
          title: parsed.title?.trim() || fallback.title,
          cleanedBullets:
            Array.isArray(parsed.bullets) && parsed.bullets.length > 0
              ? parsed.bullets.map((b) => String(b).trim()).filter(Boolean).slice(0, 6)
              : fallback.cleanedBullets,
          suggestedTag: matchedCat ?? fallback.suggestedTag,
          provider: raw.provider,
        };
      }
    } catch {
      // If small edge model returns prose bullets instead of strict JSON, parse lines gracefully
      const lines = raw.text
        .split('\n')
        .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
        .filter((l) => l.length > 3);
      if (lines.length > 0) {
        return {
          title: fallback.title,
          cleanedBullets: lines.slice(0, 5),
          suggestedTag: fallback.suggestedTag,
          provider: raw.provider,
        };
      }
    }
  }

  return { ...fallback, provider: 'local-rules' };
}

export async function runComedyPunchupAgent(
  rawText: string,
  settings: GemmaRuntimeSettings,
  onStream?: (partial: string) => void
): Promise<{ punchup: ComedyPunchup; provider: AiProviderId }> {
  const fallback = tightenComedyDeterministic(rawText);

  const system =
    'You are a sharp stand-up comedy punch-up editor running on-device. Tighten the premise into JSON only: {"setup":"tight 1-sentence setup","tags":["punchline tag 1","escalation tag 2","short closer tag 3"],"callbackIdea":"1-line callback idea"}. No markdown fences.';
  const raw = await gemmaEngine.generateRaw(system, `Comedy premise note:\n${rawText}`, settings, onStream);

  if (raw) {
    try {
      const jsonMatch = raw.text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as Partial<ComedyPunchup>;
        if (parsed.setup && Array.isArray(parsed.tags) && parsed.tags.length > 0) {
          return {
            punchup: {
              setup: parsed.setup.trim(),
              tags: parsed.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 4),
              callbackIdea: parsed.callbackIdea?.trim() || fallback.callbackIdea,
            },
            provider: raw.provider,
          };
        }
      }
    } catch {
      // fall back cleanly
    }
  }

  return { punchup: fallback, provider: 'local-rules' };
}

export async function runHandoffSynthesisAgent(
  selectedItems: CaptureItem[],
  backends: PortableBackendsConfig,
  settings: GemmaRuntimeSettings,
  onStream?: (partial: string) => void
): Promise<{ summary: string; provider: AiProviderId }> {
  const activeWriter = backends.backends[backends.primary_writer]?.label ?? backends.primary_writer;
  const secondary = backends.backends[backends.secondary]?.label ?? backends.secondary;

  const compactList = selectedItems
    .map(
      (item, idx) =>
        `${idx + 1}. [${item.category} | ${item.status.toUpperCase()}${item.pinnedNow ? ' | NOW' : ''}] ${item.title}: ${(
          item.cleanedBullets.length ? item.cleanedBullets : [item.rawText]
        ).join('; ')}`
    )
    .join('\n');

  const system =
    'You are J Phone Agent creating a crisp cross-agent executive handoff brief for ChatGPT, Gemini, or Manus. Output 3 short sections: Priority Focus, Active Context, and Recommended Next Actions. Be direct and concise.';
  const raw = await gemmaEngine.generateRaw(
    system,
    `Primary writer: ${activeWriter}. Secondary: ${secondary}.\nItems:\n${compactList}`,
    settings,
    onStream
  );

  if (raw && raw.text.length > 20) {
    return { summary: raw.text, provider: raw.provider };
  }

  // Deterministic executive handoff brief
  const nowItems = selectedItems.filter((i) => i.pinnedNow || i.category === 'Now');
  const openCount = selectedItems.filter((i) => i.status === 'open').length;
  const waitingCount = selectedItems.filter((i) => i.status === 'waiting').length;

  const lines: string[] = [
    `Executive Context (${selectedItems.length} items · ${openCount} Open · ${waitingCount} Waiting · Writer: ${activeWriter}):`,
    '',
    'Top Priorities:',
    ...(nowItems.length > 0
      ? nowItems.slice(0, 3).map((i) => `- ${i.title} (#${i.category}, ${i.status})`)
      : selectedItems.slice(0, 3).map((i) => `- ${i.title} (#${i.category}, ${i.status})`)),
    '',
    'Requested Next Step for Target Agent:',
    '- Review the structured captures below, preserve IDs for J Command OS sync, and propose concrete next actions without duplicating completed work.',
  ];

  return { summary: lines.join('\n'), provider: 'local-rules' };
}

export async function runDecisionCritiqueAgent(
  subject: string,
  answers: { deadline: boolean; lowCost: boolean; reversible: boolean },
  nowCards: CaptureItem[],
  settings: GemmaRuntimeSettings
): Promise<{ critique: string; provider: AiProviderId }> {
  const nowTitles = nowCards.map((c) => c.title).join('; ') || 'None pinned';
  const system =
    'You are a grounded, zero-fluff personal decision coach running locally on-phone. Give a sharp 2-sentence reality check weighing the decision against current NOW priorities.';
  const prompt = `Decision: "${subject}"\nUrgent deadline: ${answers.deadline ? 'Yes' : 'No'}\nLow cash/energy cost: ${
    answers.lowCost ? 'Yes' : 'No'
  }\nEasily reversible: ${answers.reversible ? 'Yes' : 'No'}\nCurrent NOW commitments: ${nowTitles}`;

  const raw = await gemmaEngine.generateRaw(system, prompt, settings);
  if (raw && raw.text.length > 15) {
    return { critique: raw.text, provider: raw.provider };
  }

  const score = Number(answers.deadline) + Number(answers.lowCost) + Number(answers.reversible);
  if (score === 3) {
    return {
      critique: `Low-friction green light. Because "${subject}" is reversible and light on cash/energy, knock it out fast without derailing your ${nowCards.length} active NOW card${nowCards.length === 1 ? '' : 's'}.`,
      provider: 'local-rules',
    };
  }
  if (!answers.reversible && !answers.lowCost) {
    return {
      critique: `High friction warning: "${subject}" locks up both resources and reversibility while you already have ${nowCards.length} NOW item${nowCards.length === 1 ? '' : 's'} open. Park it in #Idea for 24 hours before spending a dollar.`,
      provider: 'local-rules',
    };
  }
  return {
    critique: `Mixed signal on "${subject}". Finish your top NOW focus item ("${nowCards[0]?.title ?? 'active task'}") first, then revisit with a hard budget cap.`,
    provider: 'local-rules',
  };
}

// ============================================================================
// State-Aware "Ask Gemma Agent" Dispatcher (Hub & Capture Command Bar)
// ============================================================================

export async function askGemmaAgent(
  query: string,
  context: {
    captures: CaptureItem[];
    doordashSettings: DoorDashSettings;
    backendsConfig: PortableBackendsConfig;
    gemmaSettings: GemmaRuntimeSettings;
    skills?: AgentSkill[];
    connectors?: ConnectorItem[];
    voiceMode?: boolean;
  },
  onStream?: (partial: string) => void
): Promise<AgentCommandResult> {
  const start = performance.now();
  const trimmed = query.trim();
  const activeCaptures = context.captures.filter((c) => !c.deletedAt);
  const nowCards = activeCaptures.filter((c) => c.pinnedNow && c.status !== 'done').slice(0, 3);

  const activePhoneSkills = (context.skills ?? []).filter(
    (s) => s.enabled && (s.targetAgent === 'phone' || s.targetAgent === 'both')
  );
  const connectedPhoneConnectors = (context.connectors ?? []).filter(
    (c) =>
      c.enabled &&
      c.status === 'connected' &&
      (c.agentScope === 'phone' || c.agentScope === 'both')
  );

  const stateSummary = [
    `Primary writer: ${context.backendsConfig.primary_writer}`,
    `Active NOW cards (${nowCards.length}/3): ${nowCards.map((c) => `[${c.id}] ${c.title} (${c.status})`).join(' | ') || 'none'}`,
    `Open backlog: ${activeCaptures.filter((c) => c.status === 'open').length}, Waiting: ${
      activeCaptures.filter((c) => c.status === 'waiting').length
    }, Done: ${activeCaptures.filter((c) => c.status === 'done').length}`,
    `DoorDash rules: >=$${context.doordashSettings.minDollarsPerMile.toFixed(2)}/mi, >=$${context.doordashSettings.minNetHourly.toFixed(0)}/hr net, gas $${context.doordashSettings.gasCostPerMile.toFixed(2)}/mi`,
    activePhoneSkills.length > 0
      ? `Active skills: ${activePhoneSkills.map((s) => `${s.name} (${s.instructions.slice(0, 140)})`).join(' | ')}`
      : '',
    connectedPhoneConnectors.length > 0
      ? `Connected phone connectors: ${connectedPhoneConnectors.map((c) => c.name).join(', ')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const voiceRule = context.voiceMode
    ? ' Reply in natural spoken English (2-3 crisp sentences) with no raw markdown symbols.'
    : '';
  const systemInstruction = `You are J Phone Agent, an on-phone Google Gemma smart assistant on Samsung Galaxy S25 Ultra.${voiceRule} Be concise, tactical, and grounded in the user's local state below:\n${stateSummary}`;
  const gemmaTurnPrompt = formatGemmaTurnPrompt(systemInstruction, trimmed);

  // Extract deterministic actionable intents from the user's command (runs alongside Gemma)
  const suggestedActions: AgentSuggestedAction[] = [];

  // 1. Detect DoorDash offer math in natural language (e.g. "$14.50 for 5.2 miles 18 min")
  const payoutMatch = trimmed.match(/\$\s*(\d+(?:\.\d+)?)/);
  const milesMatch = trimmed.match(/(\d+(?:\.\d+)?)\s*(?:mi|mile|miles)\b/i);
  const minsMatch = trimmed.match(/(\d+(?:\.\d+)?)\s*(?:min|mins|minutes|m)\b/i);
  let doordashSummary = '';
  if (payoutMatch && milesMatch) {
    const payout = parseFloat(payoutMatch[1]);
    const miles = parseFloat(milesMatch[1]);
    const minutes = minsMatch ? parseFloat(minsMatch[1]) : Math.max(12, Math.round(miles * 3.5));
    const perMile = miles > 0 ? payout / miles : 0;
    const gas = miles * context.doordashSettings.gasCostPerMile;
    const net = Math.max(0, payout - gas);
    const netHourly = minutes > 0 ? (net / minutes) * 60 : 0;
    const keep =
      perMile >= context.doordashSettings.minDollarsPerMile &&
      netHourly >= context.doordashSettings.minNetHourly;

    doordashSummary = `Verdict: ${keep ? 'KEEP' : 'SKIP'} — $${perMile.toFixed(2)}/mi and $${netHourly.toFixed(
      2
    )}/hr net (after $${gas.toFixed(2)} est. gas for ${miles} mi in ${minutes} min).`;

    suggestedActions.push({
      type: 'open_doordash_calc',
      label: `Load $${payout.toFixed(2)} / ${miles}mi into Quick Calc`,
      payload: { payout, miles, minutes },
    });
  }

  // 2. Detect triage / priority requests
  const isTriage = /\b(triage|priorit|focus|now list|what should i do|next)\b/i.test(trimmed);
  if (isTriage) {
    const unpinnedOpen = activeCaptures.filter((c) => !c.pinnedNow && c.status === 'open');
    for (const candidate of unpinnedOpen.slice(0, 2)) {
      suggestedActions.push({
        type: 'pin_now',
        label: `Pin to NOW: ${candidate.title.slice(0, 32)}`,
        payload: { itemId: candidate.id, pinned: true },
      });
    }
  }

  // 3. Detect explicit capture / note creation
  const isCaptureCmd = /^(capture|save|add|note|remind|log)\b/i.test(trimmed);
  if (isCaptureCmd) {
    const cleaned = cleanTranscriptDeterministic(trimmed.replace(/^(capture|save|add|note|remind|log)[:\s-]*/i, ''));
    suggestedActions.push({
      type: 'create_capture',
      label: `Save #${cleaned.suggestedTag}: "${cleaned.title}"`,
      payload: {
        title: cleaned.title,
        rawText: trimmed,
        cleanedBullets: cleaned.cleanedBullets,
        category: cleaned.suggestedTag,
        pinnedNow: cleaned.suggestedTag === 'Now',
      },
    });
  }

  // 4. Detect comedy punch-up, connectors/skills, stage timer, or handoff navigation requests
  const isComedyPunch = /\b(punch ?up|comedy|joke|bit|premise|tag|callback)\b/i.test(trimmed);
  if (/\b(connector|skill|mcp|webhook|plugin)\b/i.test(trimmed)) {
    suggestedActions.push({
      type: 'navigate',
      label: 'Open Connectors & Skills',
      payload: { tab: 'connect', connectTab: /\bskill\b/i.test(trimmed) ? 'skills' : 'connectors' },
    });
  } else if (/\b(timer|set|stage|open mic)\b/i.test(trimmed)) {
    suggestedActions.push({
      type: 'navigate',
      label: 'Open Stand-Up Set Timer',
      payload: { tab: 'tools', tool: 'timer' },
    });
  } else if (/\b(handoff|export|chatgpt|manus|gemini)\b/i.test(trimmed)) {
    suggestedActions.push({
      type: 'navigate',
      label: 'Open Handoff Export',
      payload: { tab: 'connect', connectTab: 'handoff' },
    });
  }

  const webhookConn = connectedPhoneConnectors.find(
    (c) => c.category === 'webhook' && Boolean(c.endpointUrl?.trim())
  );
  if (webhookConn && /\b(send|dispatch|webhook|forward|trigger)\b/i.test(trimmed)) {
    suggestedActions.push({
      type: 'trigger_connector',
      label: `Dispatch to ${webhookConn.name}`,
      payload: { connectorId: webhookConn.id, text: trimmed },
    });
  }

  const skillsApplied = activePhoneSkills.map((s) => s.name);
  const connectorsUsed = connectedPhoneConnectors.map((c) => c.name);

  // Run on-phone Gemma / Chrome AI if active
  const raw = await gemmaEngine.generateRaw(systemInstruction, trimmed, context.gemmaSettings, onStream);
  if (raw && raw.text.length > 0) {
    return {
      reply: raw.text,
      provider: raw.provider,
      providerLabel: gemmaEngine.getBadgeText(raw.provider),
      suggestedActions,
      gemmaTurnPrompt,
      latencyMs: Math.round(performance.now() - start),
      skillsApplied,
      connectorsUsed,
    };
  }

  // Local Rules Mode intelligent state-aware response
  let localReply = '';
  if (doordashSummary) {
    localReply = doordashSummary;
  } else if (isTriage) {
    const topOpen = activeCaptures.filter((c) => c.status === 'open').slice(0, 3);
    localReply =
      topOpen.length > 0
        ? `Local Triage (${nowCards.length}/3 NOW slots used):\n${topOpen
            .map((c, i) => `${i + 1}. ${c.title} (#${c.category}${c.pinnedNow ? ' · Pinned' : ''})`)
            .join('\n')}`
        : 'Your queue is clear—no open items waiting. Use Capture to log your next move.';
  } else if (isComedyPunch) {
    const punchup = tightenComedyDeterministic(trimmed);
    localReply = `Setup: ${punchup.setup}\nTag: ${punchup.tags[0] ?? ''}\nCallback: ${punchup.callbackIdea ?? ''}`;
    suggestedActions.push({
      type: 'create_capture',
      label: 'Save Punch-Up to #Comedy',
      payload: {
        title: cleanTranscriptDeterministic(trimmed).title,
        rawText: trimmed,
        cleanedBullets: [punchup.setup, ...punchup.tags],
        category: 'Comedy',
        pinnedNow: false,
      },
    });
  } else if (isCaptureCmd) {
    const cleaned = cleanTranscriptDeterministic(trimmed);
    localReply = `Structured as #${cleaned.suggestedTag} ("${cleaned.title}"). Tap below to save straight to IndexedDB.`;
  } else {
    const cleaned = cleanTranscriptDeterministic(trimmed);
    const skillNote =
      activePhoneSkills.length > 0
        ? ` (${activePhoneSkills.length} phone skill${activePhoneSkills.length === 1 ? '' : 's'} active)`
        : '';
    localReply = `Gemma is NOT running inside this app yet, so Local Rules Mode classified this as #${cleaned.suggestedTag}${skillNote}. Switch to Cloud Agent above for live cloud reasoning, or open Edge AI to boot Gemma WebGPU locally.`;
    if (suggestedActions.length === 0) {
      suggestedActions.push({
        type: 'create_capture',
        label: `Save as #${cleaned.suggestedTag} note`,
        payload: {
          title: cleaned.title,
          rawText: trimmed,
          cleanedBullets: cleaned.cleanedBullets,
          category: cleaned.suggestedTag,
          pinnedNow: false,
        },
      });
    }
  }

  return {
    reply: localReply,
    provider: 'local-rules',
    providerLabel: gemmaEngine.getBadgeText('local-rules'),
    suggestedActions,
    gemmaTurnPrompt,
    latencyMs: Math.round(performance.now() - start),
    skillsApplied,
    connectorsUsed,
  };
}
