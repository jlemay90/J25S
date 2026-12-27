import React, { useRef, useState } from 'react';
import {
  Cpu,
  HardDrive,
  Link2,
  Play,
  Share2,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AiProviderId, CaptureItem, CategoryTag, GemmaRuntimeSettings } from '../types';
import {
  formatGemmaTurnPrompt,
  gemmaEngine,
  GemmaRuntimeStatus,
  isLoopbackUrl,
} from '../lib/gemmaRuntime';
import { Backend, liteRtlmRepository } from '../lib/LiteRtlmRepository';
import { deleteLocalGemmaModelCache, saveLocalGemmaModelFile } from '../lib/storage';
import { copyTextToClipboard } from '../lib/format';
import { downloadWebGemmaToOpfs } from '../lib/modelDownload';

interface GemmaEngineDrawerProps {
  open: boolean;
  settings: GemmaRuntimeSettings;
  status: GemmaRuntimeStatus;
  nowCards: CaptureItem[];
  onClose: () => void;
  onUpdateSettings: (next: GemmaRuntimeSettings) => void;
  onRefreshStatus: () => Promise<void>;
  onImportGalleryReply: (text: string, tag: CategoryTag) => void;
  onNotify: (msg: string) => void;
}

export const GemmaEngineDrawer: React.FC<GemmaEngineDrawerProps> = ({
  open,
  settings,
  status,
  nowCards,
  onClose,
  onUpdateSettings,
  onRefreshStatus,
  onImportGalleryReply,
  onNotify,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [cacheProgress, setCacheProgress] = useState<number | null>(null);
  const [bootStage, setBootStage] = useState<string | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [loopbackMsg, setLoopbackMsg] = useState<string | null>(null);
  const [testingLoopback, setTestingLoopback] = useState(false);
  const [galleryPaste, setGalleryPaste] = useState('');
  const [testBusy,setTestBusy] = useState(false);
  const [testResult,setTestResult] = useState('');
  const [directProgress,setDirectProgress] = useState<number | null>(null);
  const [directProgressText,setDirectProgressText] = useState('');
  const directDownloadRef=useRef<AbortController | null>(null);

  if (!open) return null;

  const handlePickModelFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBootError(null);
    setCacheProgress(1);
    try {
      const info = await saveLocalGemmaModelFile(file, (pct) => setCacheProgress(pct));
      onUpdateSettings({
        ...settings,
        cachedModelName: info.fileName,
        cachedModelSizeMB: info.sizeMB,
      });
      onNotify(`Cached ${info.fileName} (${info.sizeMB} MB) in ${info.storageType.toUpperCase()}.`);
    } catch (err) {
      setBootError(err instanceof Error ? err.message : 'Failed to store local Gemma file.');
    } finally {
      setCacheProgress(null);
      e.target.value = '';
    }
  };

  const handleBootGpu = async () => {
    setBootError(null);
    setBootStage('Initializing WebGPU...');
    try {
      const { modelName } = await liteRtlmRepository.initialize(
        {
          modelPath: settings.cachedModelName ?? undefined,
          backend: Backend.GPU(),
          maxTokens: settings.maxTokens,
          temperature: settings.temperature,
        },
        settings,
        (pct, stage) => {
          setBootStage(`${stage} (${pct}%)`);
        }
      );
      onUpdateSettings({ ...settings, preferredProvider: 'gemma-edge-gpu' });
      await onRefreshStatus();
      onNotify(`Gemma Edge WebGPU active: ${modelName}`);
    } catch (err) {
      setBootError(err instanceof Error ? err.message : 'WebGPU boot failed.');
    } finally {
      setBootStage(null);
    }
  };

  const handleDirectInstall = async () => {
    if(directDownloadRef.current || bootStage)return;
    const controller=new AbortController();directDownloadRef.current=controller;
    setBootError(null);setDirectProgress(0);setDirectProgressText('Preparing phone storage...');
    try {
      const info=await downloadWebGemmaToOpfs((percent,message)=>{
        setDirectProgress(percent);setDirectProgressText(message);
      },controller.signal);
      const next={...settings,preferredProvider:'gemma-edge-gpu' as const,
        cachedModelName:info.fileName,cachedModelSizeMB:info.sizeMB};
      onUpdateSettings(next);
      setBootStage('Booting Gemma on WebGPU...');
      const result=await liteRtlmRepository.initialize({modelPath:info.fileName,
        backend:Backend.GPU(),maxTokens:next.maxTokens,temperature:next.temperature},next,
        (pct,stage)=>setBootStage(stage+' ('+pct+'%)'));
      onNotify('Gemma booted: '+result.modelName+'. Use Test Real Gemma Response to verify actual generation.');
      await onRefreshStatus();
    } catch(error) {
      setBootError(controller.signal.aborted?'Download cancelled. No Hub data changed.':
        error instanceof Error?error.message:'Model install failed.');
    } finally {directDownloadRef.current=null;setDirectProgress(null);
      setDirectProgressText('');setBootStage(null)}
  };

  const handleTestGeneration=async()=>{
    setTestBusy(true);setTestResult('');
    try{
      const response=await gemmaEngine.generateRaw(
        'You are a helpful on-device assistant. Answer briefly.',
        'What is 7 multiplied by 8?',settings);
      setTestResult(response && response.provider!=='local-rules'
        ? 'MODEL-GENERATED ['+response.provider+']: '+response.text
        : 'NO MODEL RESPONSE. The app is currently using rules, not Gemma inference.');
    } catch(error) {setTestResult('MODEL TEST ERROR: '+(error instanceof Error?error.message:'Unknown error'))}
    finally{setTestBusy(false);await onRefreshStatus()}
  };

  const handleUnloadGpu = async () => {
    await liteRtlmRepository.close(settings);
    await onRefreshStatus();
    onNotify('Unloaded Gemma weights from GPU memory.');
  };

  const handleClearModelCache = async () => {
    await liteRtlmRepository.close(settings);
    await deleteLocalGemmaModelCache();
    onUpdateSettings({
      ...settings,
      cachedModelName: null,
      cachedModelSizeMB: null,
      preferredProvider: settings.preferredProvider === 'gemma-edge-gpu' ? 'auto' : settings.preferredProvider,
    });
    await onRefreshStatus();
    onNotify('Cleared cached Gemma weight file from browser storage.');
  };

  const handleTestLoopback = async () => {
    setTestingLoopback(true);
    setLoopbackMsg(null);
    try {
      const res = await gemmaEngine.testLoopbackConnection(settings);
      setLoopbackMsg(res.message);
      if (res.ok) {
        onUpdateSettings({
          ...settings,
          preferredProvider: 'gemma-loopback',
          loopbackModel: res.detectedModels[0] || settings.loopbackModel,
        });
      }
      await onRefreshStatus();
    } finally {
      setTestingLoopback(false);
    }
  };

  const handleSendContextToGallery = async () => {
    const contextText =
      nowCards.length > 0
        ? nowCards.map((c, i) => `${i + 1}. [#${c.category}] ${c.title}: ${c.cleanedBullets.join('; ')}`).join('\n')
        : 'No NOW items pinned yet.';
    const prompt = formatGemmaTurnPrompt(
      'You are J Phone Agent running inside Google AI Edge Gallery on Galaxy S25 Ultra. Review my active NOW deck and give 3 razor-sharp action bullets.',
      contextText
    );
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'J Phone Agent → Google AI Edge Gallery',
          text: prompt,
        });
        onNotify('Opened Android Share sheet for Google AI Edge Gallery.');
        return;
      } catch {
        // fallback to copy
      }
    }
    const ok = await copyTextToClipboard(prompt);
    onNotify(ok ? 'Copied Gemma prompt for Google AI Edge Gallery.' : 'Copy failed.');
  };

  const providerOptions: Array<{ id: GemmaRuntimeSettings['preferredProvider']; label: string }> = [
    { id: 'auto', label: 'Auto (Best Local)' },
    { id: 'gemma-edge-gpu', label: 'WebGPU Gemma' },
    { id: 'gemma-loopback', label: '127.0.0.1 Loopback' },
    { id: 'chrome-ai', label: 'Chrome Prompt API' },
    { id: 'edge-gallery', label: 'AI Edge Gallery' },
    { id: 'local-rules', label: 'Local Rules Only' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-t-3xl border border-[#242C37] bg-[#14181E] shadow-2xl sm:rounded-2xl">
        <div className="mx-auto mt-3 h-1.5 w-10 rounded-full bg-slate-700 sm:hidden" />

        <div className="flex items-center justify-between border-b border-[#242C37] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Cpu className="h-5 w-5 text-sky-400" />
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                On-Phone Google Gemma / AI Edge
              </h2>
              <p className="font-mono text-xs text-slate-400">
                100% private on handset · zero external API keys
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Gemma runtime drawer"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-400 hover:bg-[#1B2129] hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Active Engine Summary */}
          <div className="rounded-xl border border-[#242C37] bg-[#0B0D10] p-3.5">
            <p className="text-xs text-slate-400">Active Runtime</p>
            <p className="mt-0.5 text-sm font-semibold text-emerald-300">{status.badgeText}</p>
            <p className="mt-1 text-xs text-slate-400">{status.detailText}</p>
            <p className="mt-2 font-mono text-[11px] text-slate-500">
              WebGPU: {status.webGpuSupported ? 'Supported' : 'Unavailable'} · Chrome Prompt API:{' '}
              {status.chromeAiAvailable ? 'Detected' : 'Not exposed'}
            </p>
          </div>

          {/* Preferred Mode Selector */}
          <div>
            <p className="mb-2 text-xs font-medium text-slate-400">Agent Provider Mode</p>
            <div className="flex flex-wrap gap-1.5">
              {providerOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={async () => {
                    onUpdateSettings({ ...settings, preferredProvider: opt.id });
                    await onRefreshStatus();
                  }}
                  className={`min-h-[36px] rounded-lg border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    settings.preferredProvider === opt.id
                      ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                      : 'border-[#242C37] bg-[#0B0D10] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex gap-3 rounded-xl border border-[#242C37] bg-[#0B0D10] p-3">
            <input type="checkbox" checked={Boolean(settings.thinkingEnabled)}
              className="mt-1 h-5 w-5 accent-sky-400"
              onChange={e=>onUpdateSettings({...settings,thinkingEnabled:e.target.checked})}/>
            <span className="text-sm text-slate-200"><strong>Gemma 4 Thinking Mode</strong>
              <span className="mt-1 block text-xs text-slate-400">Optional model reasoning, which may be slower. Thoughts are not shown, and tool requests never execute automatically.</span>
            </span>
          </label>

          {/* 1. Direct MediaPipe GenAI WebGPU Gemma Loader */}
          <div className="space-y-3 rounded-xl border border-[#242C37] bg-[#0B0D10] p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <HardDrive className="h-4 w-4 text-sky-400" />
                <h3 className="text-sm font-semibold text-slate-100">
                  1. Direct WebGPU Gemma Model (Google AI Edge)
                </h3>
              </div>
              {status.gpuModelLoaded && (
                <span className="font-mono text-[11px] font-semibold text-emerald-400">
                  GPU LOADED
                </span>
              )}
            </div>
            <p className="text-xs leading-relaxed text-slate-400">
              Mount a quantized Gemma MediaPipe bundle (<span className="font-mono text-slate-300">.task</span> or{' '}
              <span className="font-mono text-slate-300">.bin</span>) once from your S25 Ultra
              Downloads folder. It caches locally in OPFS and runs directly on Adreno WebGPU offline.
            </p>

            <input
              ref={fileRef}
              type="file"
              accept=".task,.bin"
              onChange={handlePickModelFile}
              className="hidden"
            />

            {settings.cachedModelName ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#242C37] bg-[#14181E] px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate font-mono text-xs text-slate-200">
                    {settings.cachedModelName}
                  </p>
                  <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {settings.cachedModelSizeMB ?? '?'} MB cached on phone
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleClearModelCache}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-red-500/30 px-2.5 text-xs text-red-300 hover:bg-red-500/15"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove
                </button>
              </div>
            ) : (
              <p className="font-mono text-[11px] text-slate-500">
                No local Gemma .task/.bin weight file cached yet.
              </p>
            )}

            {cacheProgress !== null && (
              <div className="space-y-1">
                <p className="font-mono text-xs text-sky-300">
                  Caching weights into OPFS... {cacheProgress}%
                </p>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full bg-sky-400 transition-all"
                    style={{ width: `${cacheProgress}%` }}
                  />
                </div>
              </div>
            )}

            {bootStage && <p className="font-mono text-xs text-sky-300">{bootStage}</p>}
            {bootError && (
              <p className="rounded-lg border border-red-500/35 bg-red-500/10 p-2.5 text-xs text-red-200">
                {bootError}
              </p>
            )}

            <div className="space-y-2 border-t border-[#242C37] pt-3 pb-3">
              <button type="button" onClick={() => void handleDirectInstall()} disabled={directProgress!==null || Boolean(bootStage)}
                className="min-h-[46px] w-full rounded-xl bg-sky-500 px-3 text-xs font-semibold text-slate-950 disabled:opacity-40">
                {directProgress!==null?'Installing Gemma on phone...':'Download & Start Embedded Gemma (1.9 GiB)'}
              </button>
              {directProgress!==null && <div className="space-y-2" role="status">
                <p className="text-xs text-sky-200">{directProgressText} · {directProgress}%</p>
                <progress max="100" value={directProgress} className="w-full" />
                <button type="button" onClick={()=>directDownloadRef.current?.abort()}
                  className="min-h-[36px] rounded border border-red-500/50 px-3 text-xs text-red-300">Cancel Download</button>
              </div>}
              <p className="text-xs text-slate-400">Starts only after your tap. Downloads the Gemma 4 E2B WebGPU bundle from the LiteRT community to this app's private phone storage. A secure HTTPS origin and sufficient storage are required.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#242C37] bg-[#1B2129] px-3.5 text-xs font-semibold text-slate-100 hover:border-sky-500/50"
              >
                <Upload className="h-3.5 w-3.5 text-sky-400" />
                Pick Local Gemma File
              </button>

              {settings.cachedModelName && !status.gpuModelLoaded && (
                <button
                  type="button"
                  disabled={Boolean(bootStage)}
                  onClick={handleBootGpu}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
                >
                  <Play className="h-3.5 w-3.5" />
                  Boot on WebGPU
                </button>
              )}

              {status.gpuModelLoaded && (
                <button
                  type="button"
                  onClick={handleUnloadGpu}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
                >
                  <Square className="h-3.5 w-3.5" />
                  Unload GPU RAM
                </button>
              )}
            </div>
            <div className="mt-3 space-y-2 border-t border-[#242C37] pt-3">
              <button type="button" onClick={() => void handleTestGeneration()} disabled={testBusy}
                className="min-h-[42px] w-full rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 text-xs font-semibold text-sky-200 disabled:opacity-40">
                {testBusy?'Checking model output...':'Test Real Gemma Response'}
              </button>
              {testResult && <p role="status" className="whitespace-pre-wrap break-words text-xs text-slate-200">{testResult}</p>}
            </div>
          </div>

          {/* 2. On-Phone 127.0.0.1 Loopback Server */}
          <div className="space-y-3 rounded-xl border border-[#242C37] bg-[#0B0D10] p-4">
            <div className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                2. Phone Loopback Gemma Daemon (127.0.0.1)
              </h3>
            </div>
            <p className="text-xs text-slate-400">
              If you run Gemma locally in Termux / Ollama / LiteRT server on your phone, connect over
              loopback only (external hosts are strictly blocked).
            </p>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] text-slate-400">Loopback URL</label>
                <input
                  type="url"
                  value={settings.loopbackUrl}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, loopbackUrl: e.target.value })
                  }
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-[#242C37] bg-[#14181E] px-3 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400">Local Gemma Model Tag</label>
                <input
                  type="text"
                  value={settings.loopbackModel}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, loopbackModel: e.target.value })
                  }
                  placeholder="gemma3:4b"
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-[#242C37] bg-[#14181E] px-3 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>

            {!isLoopbackUrl(settings.loopbackUrl) && (
              <p className="text-xs text-red-300">
                Only 127.0.0.1 or localhost addresses are allowed.
              </p>
            )}

            {loopbackMsg && <p className="text-xs text-slate-300">{loopbackMsg}</p>}

            <button
              type="button"
              disabled={testingLoopback || !isLoopbackUrl(settings.loopbackUrl)}
              onClick={handleTestLoopback}
              className="min-h-[40px] rounded-xl border border-[#242C37] bg-[#1B2129] px-3.5 text-xs font-semibold text-slate-100 hover:border-sky-500/50 disabled:opacity-40"
            >
              {testingLoopback ? 'Probing 127.0.0.1...' : 'Test Local Gemma Server'}
            </button>
          </div>

          {/* 3. Google AI Edge Gallery Native Android App Bridge */}
          <div className="space-y-3 rounded-xl border border-[#242C37] bg-[#0B0D10] p-4">
            <div className="flex items-center gap-2">
              <Share2 className="h-4 w-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                3. Google AI Edge Gallery App Bridge (.litertlm)
              </h3>
            </div>
            <p className="text-xs text-slate-400">
              Using the native Android Google AI Edge Gallery app for your on-phone Gemma model?
              Share your live NOW context in Gemma turn format, then paste the response back below.
            </p>
            <button
              type="button"
              onClick={handleSendContextToGallery}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-sky-500 px-3.5 text-xs font-semibold text-slate-950 hover:bg-sky-400"
            >
              <Share2 className="h-3.5 w-3.5" />
              Share NOW Context to AI Edge Gallery
            </button>

            <div className="space-y-2 pt-1">
              <textarea
                value={galleryPaste}
                onChange={(e) => setGalleryPaste(e.target.value)}
                rows={3}
                placeholder="Paste response copied from Google AI Edge Gallery to save straight into local captures..."
                className="w-full rounded-xl border border-[#242C37] bg-[#14181E] p-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={!galleryPaste.trim()}
                onClick={() => {
                  onImportGalleryReply(galleryPaste.trim(), 'Now');
                  setGalleryPaste('');
                  onClose();
                }}
                className="min-h-[40px] rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
              >
                Import Gallery Output as #Now Capture
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
