import { AiProviderId, GemmaRuntimeSettings } from '../types';
import { gemmaEngine, GemmaRuntimeStatus } from './gemmaRuntime';

export type WebBackendDescriptor = {
  readonly type: 'GPU' | 'CPU';
};

export const Backend = {
  GPU: (): WebBackendDescriptor => ({ type: 'GPU' }),
  CPU: (): WebBackendDescriptor => ({ type: 'CPU' }),
} as const;

export interface WebEngineConfig {
  modelPath?: string;
  backend?: WebBackendDescriptor;
  maxTokens?: number;
  temperature?: number;
}

type StatusListener = (status: GemmaRuntimeStatus) => void;

/**
 * Pure TypeScript Web Repository managing in-browser Google AI Edge / Gemma inference
 * (WebGPU via MediaPipe GenAI OPFS cache, 127.0.0.1 loopback, Chrome Prompt API, and Local Rules fallback).
 */
export class LiteRtlmRepository {
  private listeners = new Set<StatusListener>();
  private currentConfig: WebEngineConfig = {
    backend: Backend.GPU(),
  };

  private currentStatus: GemmaRuntimeStatus = {
    activeProvider: 'local-rules',
    badgeText: 'Local Rules Mode',
    detailText: 'Instant offline deterministic engine (0 MB GPU RAM)',
    webGpuSupported: typeof navigator !== 'undefined' && 'gpu' in navigator,
    chromeAiAvailable: false,
    gpuModelLoaded: false,
    gpuModelName: null,
    loopbackConnected: false,
    loopbackModelName: null,
    isBusy: false,
    loadProgress: null,
    lastError: null,
  };

  public getStatus(): GemmaRuntimeStatus {
    return this.currentStatus;
  }

  public getConfig(): WebEngineConfig {
    return this.currentConfig;
  }

  public subscribe(listener: StatusListener): () => void {
    this.listeners.add(listener);
    listener(this.currentStatus);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(next: GemmaRuntimeStatus): GemmaRuntimeStatus {
    this.currentStatus = next;
    for (const listener of this.listeners) {
      listener(next);
    }
    return next;
  }

  public async refreshStatus(settings: GemmaRuntimeSettings): Promise<GemmaRuntimeStatus> {
    const probed = await gemmaEngine.probeCapabilities(settings);
    return this.emit({
      ...probed,
      isBusy: this.currentStatus.isBusy,
      loadProgress: this.currentStatus.loadProgress,
      lastError: this.currentStatus.lastError,
    });
  }

  /**
   * Initializes the browser WebGPU Gemma engine from cached OPFS/IndexedDB weights.
   */
  public async initialize(
    config: WebEngineConfig,
    settings: GemmaRuntimeSettings,
    onProgress?: (pct: number, stage: string) => void
  ): Promise<{ modelName: string; status: GemmaRuntimeStatus }> {
    this.currentConfig = {
      ...this.currentConfig,
      ...config,
    };

    const effectiveSettings: GemmaRuntimeSettings = {
      ...settings,
      cachedModelName: config.modelPath ?? settings.cachedModelName,
      maxTokens: config.maxTokens ?? settings.maxTokens,
      temperature: config.temperature ?? settings.temperature,
    };

    this.emit({
      ...this.currentStatus,
      isBusy: true,
      loadProgress: 5,
      lastError: null,
    });

    try {
      const { modelName } = await gemmaEngine.bootCachedGemmaWebGpu(
        effectiveSettings,
        (pct, stage) => {
          this.emit({
            ...this.currentStatus,
            isBusy: true,
            loadProgress: pct,
            detailText: stage,
          });
          onProgress?.(pct, stage);
        }
      );

      const probed = await gemmaEngine.probeCapabilities({
        ...effectiveSettings,
        preferredProvider: 'gemma-edge-gpu',
      });

      const ready = this.emit({
        ...probed,
        isBusy: false,
        loadProgress: null,
        lastError: null,
      });

      return { modelName, status: ready };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const probed = await gemmaEngine.probeCapabilities(effectiveSettings);
      this.emit({
        ...probed,
        isBusy: false,
        loadProgress: null,
        lastError: msg,
      });
      throw err;
    }
  }

  public async generateResponse(
    systemInstruction: string,
    userPrompt: string,
    settings: GemmaRuntimeSettings,
    onStream?: (partial: string) => void
  ): Promise<{ text: string; provider: AiProviderId } | null> {
    return gemmaEngine.generateRaw(systemInstruction, userPrompt, settings, onStream);
  }

  public async close(settings: GemmaRuntimeSettings): Promise<GemmaRuntimeStatus> {
    gemmaEngine.unloadGpuModel();
    const probed = await gemmaEngine.probeCapabilities(settings);
    return this.emit({
      ...probed,
      isBusy: false,
      loadProgress: null,
      lastError: null,
    });
  }
}

export const liteRtlmRepository = new LiteRtlmRepository();
