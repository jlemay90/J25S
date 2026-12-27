import {
  ALL_CATEGORIES,
  AgentSkill,
  CaptureItem,
  CategoryTag,
  CloudAgentSettings,
  ConnectorItem,
  DoorDashSettings,
  GemmaRuntimeSettings,
  HubItemExport,
  ItemStatus,
  JokeCard,
  PersistedAppState,
  PortableBackendsConfig,
  VoiceChatMessage,
} from '../types';

const LS_KEY = 'j_phone_agent_state_v1';
const IDB_NAME = 'j_phone_agent_db';
const IDB_VERSION = 2;
const KV_STORE = 'kv';
const MODEL_STORE = 'gemma_models';
const OPFS_MODEL_DIR = 'gemma_edge_models';

export const DEFAULT_BACKENDS_CONFIG: PortableBackendsConfig = {
  version: '1.1',
  updated_at: new Date().toISOString(),
  primary_writer: 'phone_local',
  secondary: 'j_command_os',
  backends: {
    phone_local: {
      id: 'phone_local',
      label: 'Phone Local (S25 Ultra)',
      role: 'primary_writer',
      transport: 'indexeddb_local',
      schema: 'hub_items_v1',
      offline_capable: true,
      notes: 'Primary offline IndexedDB + OPFS Gemma Edge store on handset.',
    },
    j_command_os: {
      id: 'j_command_os',
      label: 'J Command OS',
      role: 'secondary',
      transport: 'json_snapshot',
      schema: 'hub_items_v1',
      offline_capable: true,
      notes: 'Secondary hub synced via portable JSON snapshots and handoff exports.',
    },
  },
};

export const DEFAULT_DOORDASH_SETTINGS: DoorDashSettings = {
  minDollarsPerMile: 2.0,
  minNetHourly: 22.0,
  gasCostPerMile: 0.18,
};

export const DEFAULT_GEMMA_SETTINGS: GemmaRuntimeSettings = {
  preferredProvider: 'auto',
  loopbackUrl: 'http://127.0.0.1:11434',
  loopbackModel: 'gemma3:4b',
  maxTokens: 512,
  temperature: 0.6,
  thinkingEnabled: false,
  cachedModelName: null,
  cachedModelSizeMB: null,
  wasmPath: '/gemma-wasm',
};

export const DEFAULT_CLOUD_SETTINGS: CloudAgentSettings = {
  enabled: true,
  provider: 'gemini-cloud',
  model: 'gemini-helium',
  customEndpointUrl: '',
  voiceName: 'auto',
  voiceRate: 1.05,
  autoSpeakReplies: true,
  handsFreeLoop: false,
  defaultTarget: 'phone',
  includeNowContext: true,
  includeActiveSkills: true,
};

export const DEFAULT_CONNECTORS: ConnectorItem[] = [
  {
    id: 'conn-gemma-edge',
    name: 'On-Phone Gemma Edge',
    category: 'device',
    description:
      'Private local Gemma 4 / WebGPU, 127.0.0.1 loopback, and Chrome Prompt API runtime running directly on your handset.',
    status: 'connected',
    enabled: true,
    authType: 'local-loopback',
    capabilities: ['Offline voice chat', 'Capture structuring', 'Zero-cloud triage'],
    agentScope: 'phone',
    lastTestedAt: null,
    lastTestNote: 'Always ready on device',
    builtIn: true,
  },
  {
    id: 'conn-gemini-cloud',
    name: 'Gemini Cloud Agent',
    category: 'cloud-ai',
    description:
      'High-reasoning Google Gemini Interactions API (Gemini Helium / 4 Neon / 4 Carbon) via server or device-local BYOK key.',
    status: 'disconnected',
    enabled: true,
    endpointUrl: '/api/cloud-agent/chat',
    authType: 'api-key',
    capabilities: ['Multi-turn cloud chat', 'Deep analysis', 'Skill orchestration'],
    agentScope: 'cloud',
    lastTestedAt: null,
    lastTestNote: 'Configure server GEMINI_API_KEY or add local key',
    builtIn: true,
  },
  {
    id: 'conn-j-command-os',
    name: 'J Command OS Hub',
    category: 'productivity',
    description:
      'Portable hub_items JSON & Firebase account sync bridge between Phone Local and your desktop command hub.',
    status: 'connected',
    enabled: true,
    authType: 'oauth-bridge',
    capabilities: ['Sync NOW cards', 'Export hub_items JSON', 'Cross-device state'],
    agentScope: 'both',
    lastTestedAt: null,
    lastTestNote: 'Portable snapshot & account sync active',
    builtIn: true,
  },
  {
    id: 'conn-macrodroid',
    name: 'MacroDroid Android Bridge',
    category: 'device',
    description:
      'Zero-secret Android deep-link triggers for Android Auto, arriving home, side-button voice capture, and stage timer.',
    status: 'connected',
    enabled: true,
    authType: 'none',
    capabilities: ['Launch Talk hands-free', 'Auto-ingest notes', 'Android Auto triggers'],
    agentScope: 'phone',
    lastTestedAt: null,
    lastTestNote: 'Ready in Connect → Triggers',
    builtIn: true,
  },
  {
    id: 'conn-mcp-server',
    name: 'Remote MCP Server',
    category: 'mcp',
    description:
      'Connect any Model Context Protocol (MCP) HTTP endpoint to expose external tools, repos, or databases to your Cloud Agent.',
    status: 'disconnected',
    enabled: false,
    endpointUrl: '',
    authType: 'bearer',
    capabilities: ['External tool calls', 'Structured context', 'Custom APIs'],
    agentScope: 'cloud',
    lastTestedAt: null,
    lastTestNote: 'Add your MCP server URL to connect',
    builtIn: true,
  },
  {
    id: 'conn-webhook-automation',
    name: 'Automation Webhook (n8n / Zapier / Make)',
    category: 'webhook',
    description:
      'Dispatch voice commands, saved captures, or agent replies directly to your personal automation webhook.',
    status: 'disconnected',
    enabled: false,
    endpointUrl: '',
    authType: 'bearer',
    capabilities: ['POST voice notes', 'Trigger automations', 'Forward briefs'],
    agentScope: 'both',
    lastTestedAt: null,
    lastTestNote: 'Paste a webhook URL and tap Test',
    builtIn: true,
  },
  {
    id: 'conn-google-workspace',
    name: 'Google Workspace Bridge',
    category: 'productivity',
    description:
      'Connect a Calendar, Gmail, or Drive webhook / Apps Script URL so your agents can draft emails or check schedule context.',
    status: 'disconnected',
    enabled: false,
    endpointUrl: '',
    authType: 'oauth-bridge',
    capabilities: ['Calendar context', 'Draft replies', 'Drive handoff'],
    agentScope: 'cloud',
    lastTestedAt: null,
    lastTestNote: 'Optional webhook or Apps Script bridge',
    builtIn: true,
  },
];

export const DEFAULT_SKILLS: AgentSkill[] = [
  {
    id: 'skill-voice-concierge',
    name: 'Hands-Free Voice Concierge',
    slug: 'voice-concierge',
    description: 'Keeps spoken replies crisp, natural, and scannable while driving or walking.',
    instructions:
      'Respond in natural spoken English: 2 to 4 short sentences max unless the user explicitly asks for a deep dive. Avoid raw markdown symbols, tables, or long bullet dumps when speaking aloud. Lead with the direct answer first.',
    triggers: ['quick question', 'hey agent', 'brief me', 'hands free'],
    targetAgent: 'both',
    enabled: true,
    category: 'voice',
    builtIn: true,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'skill-now-triage',
    name: 'NOW Priority Triage',
    slug: 'now-triage',
    description: 'Evaluates your active 3-slot NOW deck and open backlog to pick the highest-leverage next move.',
    instructions:
      'Inspect the user’s active NOW focus cards and open/waiting counts. Recommend one clear next move, call out stale waiting items, and keep the NOW deck strictly capped at 3 active priorities.',
    triggers: ['triage my now list', 'what should i do next', 'priorities today'],
    targetAgent: 'both',
    enabled: true,
    requiredConnectors: ['conn-j-command-os'],
    category: 'productivity',
    builtIn: true,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'skill-doordash-strategist',
    name: 'DoorDash Shift Strategist',
    slug: 'doordash-strategist',
    description: 'Scores spoken delivery offers instantly against your $/mile, net hourly, and gas targets.',
    instructions:
      'When the user mentions a delivery payout, miles, and/or minutes, immediately calculate $/mile and net $/hr after gas using their DoorDash thresholds. Give a decisive KEEP or SKIP verdict in the very first sentence.',
    triggers: ['check $14 for 5 miles', 'keep or skip', 'doordash offer'],
    targetAgent: 'phone',
    enabled: true,
    requiredConnectors: ['conn-gemma-edge'],
    category: 'doordash',
    builtIn: true,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'skill-comedy-punchup',
    name: 'Stand-Up Comedy Punch-Up',
    slug: 'comedy-punchup',
    description: 'Tightens spoken premises into sharp setups, escalation tags, and callback closers.',
    instructions:
      'Act as a razor-sharp stand-up comedy writer. Trim throat-clearing, sharpen the premise into one punchy setup, pitch 2 to 3 escalating tags, and suggest one callback to tie into the user’s existing bits.',
    triggers: ['punch up this bit', 'comedy premise', 'new joke tag'],
    targetAgent: 'both',
    enabled: true,
    category: 'comedy',
    builtIn: true,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'skill-cloud-analyst',
    name: 'Cloud Deep Analyst',
    slug: 'cloud-analyst',
    description: 'Uses Cloud Agent reasoning for technical architecture, research, and multi-step execution plans.',
    instructions:
      'When running on the Cloud Agent, synthesize structured, step-by-step plans with trade-offs, edge cases, and concrete next actions. Offer to package key outputs for J Command OS handoff when appropriate.',
    triggers: ['research', 'compare options', 'architect', 'deep dive'],
    targetAgent: 'cloud',
    enabled: true,
    requiredConnectors: ['conn-gemini-cloud'],
    category: 'research',
    builtIn: true,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'skill-decision-coach',
    name: '3-Question Impulse Gate',
    slug: 'decision-coach',
    description: 'Applies a fast reality check (deadline, low cost, reversible) before impulse purchases or side quests.',
    instructions:
      'Whenever the user asks whether to buy something or start a new project, test three gates: urgent deadline, low cash/energy cost, and easy reversibility. Recommend EXECUTE NOW, SLEEP ON IT 24H, or SKIP.',
    triggers: ['should i buy', 'decision check', 'worth starting'],
    targetAgent: 'phone',
    enabled: false,
    category: 'productivity',
    builtIn: true,
    updatedAt: new Date().toISOString(),
  },
];

function createStarterState(): PersistedAppState {
  const now = Date.now();
  const iso = (minsAgo: number) => new Date(now - minsAgo * 60_000).toISOString();

  const captures: CaptureItem[] = [
    {
      id: 'cap-now-1',
      title: 'Mount local Gemma Edge model on S25 Ultra',
      rawText:
        'Drop Gemma .task or .bin weights from phone Downloads into the Gemma Edge drawer or link AI Edge Gallery for full offline agent triage.',
      cleanedBullets: [
        'Open the Gemma Edge badge in the top bar to mount local .task/.bin weights into OPFS',
        'Verify WebGPU GPU acceleration or connect 127.0.0.1 phone loopback',
        'Fallback Local Rules Mode remains active with zero delay whenever GPU weights are unloaded',
      ],
      category: 'Now',
      status: 'open',
      pinnedNow: true,
      aiModeUsed: 'local-rules',
      createdAt: iso(95),
      updatedAt: iso(40),
      deletedAt: null,
    },
    {
      id: 'cap-now-2',
      title: 'Wire MacroDroid Android Auto trigger to Quick Calc',
      rawText:
        'Copy the DoorDash Quick Calc deep-link from Triggers into MacroDroid Open Website action on Bluetooth Android Auto connect.',
      cleanedBullets: [
        'Open Triggers tab and copy the Android Auto -> DoorDash Quick Calc URL',
        'Paste into MacroDroid Open Website / URL action',
        'Keep $2.00/mi and $22/hr net thresholds tuned for peak dinner hours',
      ],
      category: 'DoorDash',
      status: 'open',
      pinnedNow: true,
      aiModeUsed: 'local-rules',
      createdAt: iso(180),
      updatedAt: iso(65),
      deletedAt: null,
    },
    {
      id: 'cap-now-3',
      title: 'Tighten 5-minute open mic closer',
      rawText:
        'Self-checkout machines accuse you of stealing while making you work an unpaid shift. Add callback to tipping the touchscreen.',
      cleanedBullets: [
        'Premise: Unpaid cashier shift at self-checkout with an attitude problem',
        'Beat: "Unexpected item in bagging area" sounds like a TSA pat-down over oat milk',
        'Closer callback: Screen flips around asking for a 22% tip after you scanned your own groceries',
      ],
      comedyPunchup: {
        setup:
          'Self-checkout turned grocery shopping into an unpaid internship where the register still suspects you of embezzling avocados.',
        tags: [
          'The red flashing light makes the whole store look at you like you just tried to smuggle a rotisserie chicken through customs.',
          'At least let me put "Junior Cashier — Kroger" on my LinkedIn.',
          'Then the screen spins around asking for a 20% tip. Who am I tipping—me?',
        ],
        callbackIdea: 'Call back to the 20% tip screen during the DoorDash parking lot bit.',
      },
      category: 'Comedy',
      status: 'waiting',
      pinnedNow: true,
      aiModeUsed: 'local-rules',
      createdAt: iso(240),
      updatedAt: iso(110),
      deletedAt: null,
    },
    {
      id: 'cap-handoff-1',
      title: 'Sync portable JSON snapshot to J Command OS',
      rawText:
        'At end of night, export hub_items JSON from Handoff or Export Backup from Hub so Phone Local stays primary writer.',
      cleanedBullets: [
        'Use Handoff tab to copy Markdown brief for ChatGPT, Gemini, or Manus',
        'Export hub_items JSON whenever updating J Command OS secondary archive',
      ],
      category: 'Handoff',
      status: 'open',
      pinnedNow: false,
      aiModeUsed: 'local-rules',
      createdAt: iso(310),
      updatedAt: iso(160),
      deletedAt: null,
    },
  ];

  const jokeCards: JokeCard[] = [
    {
      id: 'joke-1',
      premise: 'Self-Checkout Unpaid Shift',
      bullets: [
        'Unpaid cashier internship that accuses you of theft',
        'Red light above register = TSA pat-down over oat milk',
        'Screen spins around asking for a 20% tip',
      ],
      estSeconds: 90,
      captureId: 'cap-now-3',
    },
    {
      id: 'joke-2',
      premise: 'Apartment Complex Gate Codes',
      bullets: [
        'Customer notes: "Just follow someone in" like a heist movie',
        'Building numbers designed in complete darkness with zero pattern',
        'Third floor walk-up with two 24-packs of sparkling water',
      ],
      estSeconds: 105,
    },
    {
      id: 'joke-3',
      premise: 'Phone AI Running Local',
      bullets: [
        'My phone has an entire AI model offline just to tell me not to buy dumb gadgets at 2 AM',
        'Airplane mode smarter than my 2019 decisions',
        'Callback: Even my phone asks for a 20% tip',
      ],
      estSeconds: 75,
    },
  ];

  return {
    version: 2,
    captures,
    backendsConfig: DEFAULT_BACKENDS_CONFIG,
    doordashSettings: DEFAULT_DOORDASH_SETTINGS,
    jokeCards,
    gemmaSettings: DEFAULT_GEMMA_SETTINGS,
    cloudSettings: DEFAULT_CLOUD_SETTINGS,
    connectors: DEFAULT_CONNECTORS,
    skills: DEFAULT_SKILLS,
    voiceHistory: [],
    lastBackupAt: null,
  };
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KV_STORE)) {
        db.createObjectStore(KV_STORE);
      }
      if (!db.objectStoreNames.contains(MODEL_STORE)) {
        db.createObjectStore(MODEL_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export function loadStateSync(): PersistedAppState {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedAppState>;
      return hydrateState(parsed);
    }
  } catch {
    // ignore corrupted localStorage and fall through
  }
  return createStarterState();
}

export async function loadStateAsync(): Promise<PersistedAppState> {
  try {
    const db = await openDB();
    const stored = await new Promise<Partial<PersistedAppState> | undefined>((resolve, reject) => {
      const tx = db.transaction(KV_STORE, 'readonly');
      const req = tx.objectStore(KV_STORE).get('app_state');
      req.onsuccess = () => resolve(req.result as Partial<PersistedAppState> | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (stored && Array.isArray(stored.captures)) {
      const hydrated = hydrateState(stored);
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(hydrated));
      } catch {
        // localStorage quota exceeded; IndexedDB still holds authoritative data
      }
      return hydrated;
    }
  } catch {
    // Fallback to sync localStorage state
  }
  return loadStateSync();
}

export async function saveState(state: PersistedAppState): Promise<void> {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(state));
  } catch {
    // Ignore localStorage quota overflow; IndexedDB persists full payload
  }
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(KV_STORE, 'readwrite');
      tx.objectStore(KV_STORE).put(state, 'app_state');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // localStorage mirror already persisted
  }
}

function hydrateState(partial: Partial<PersistedAppState>): PersistedAppState {
  const starter = createStarterState();
  return {
    version: 2,
    captures: Array.isArray(partial.captures) ? partial.captures : starter.captures,
    backendsConfig:
      partial.backendsConfig && partial.backendsConfig.backends
        ? partial.backendsConfig
        : starter.backendsConfig,
    doordashSettings: {
      ...DEFAULT_DOORDASH_SETTINGS,
      ...(partial.doordashSettings ?? {}),
    },
    jokeCards: Array.isArray(partial.jokeCards) ? partial.jokeCards : starter.jokeCards,
    gemmaSettings: {
      ...DEFAULT_GEMMA_SETTINGS,
      ...(partial.gemmaSettings ?? {}),
    },
    cloudSettings: {
      ...DEFAULT_CLOUD_SETTINGS,
      ...(partial.cloudSettings ?? {}),
    },
    connectors:
      Array.isArray(partial.connectors) && partial.connectors.length > 0
        ? partial.connectors
        : starter.connectors,
    skills:
      Array.isArray(partial.skills) && partial.skills.length > 0
        ? partial.skills
        : starter.skills,
    voiceHistory: Array.isArray(partial.voiceHistory)
      ? (partial.voiceHistory as VoiceChatMessage[]).slice(-50)
      : [],
    lastBackupAt: partial.lastBackupAt ?? null,
  };
}

// ============================================================================
// OPFS / IndexedDB Blob Storage for Local Google Gemma (.task / .bin) Weights
// ============================================================================

export interface CachedModelInfo {
  fileName: string;
  sizeBytes: number;
  sizeMB: number;
  storageType: 'opfs' | 'indexeddb';
}

export async function saveLocalGemmaModelFile(
  file: File,
  onProgress?: (percent: number) => void
): Promise<CachedModelInfo> {
  onProgress?.(5);
  // Prefer Origin Private File System (OPFS) for large multi-hundred-MB Gemma weights
  if (typeof navigator !== 'undefined' && navigator.storage && 'getDirectory' in navigator.storage) {
    try {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle(OPFS_MODEL_DIR, { create: true });
      // Remove any older cached model files to keep S25 Ultra browser storage tidy
      for await (const [existingName] of (dir as unknown as AsyncIterable<[string, FileSystemHandle]>)) {
        await dir.removeEntry(existingName).catch(() => {});
      }
      const handle = await dir.getFileHandle(file.name, { create: true });
      const writable = await handle.createWritable();
      const total = file.size || 1;
      const chunkSize = 4 * 1024 * 1024; // 4MB streaming chunks to avoid RAM spikes on mobile
      let offset = 0;
      while (offset < total) {
        const slice = file.slice(offset, Math.min(offset + chunkSize, total));
        const buf = await slice.arrayBuffer();
        await writable.write(buf);
        offset += buf.byteLength;
        onProgress?.(Math.min(98, Math.round((offset / total) * 100)));
      }
      await writable.close();
      onProgress?.(100);
      return {
        fileName: file.name,
        sizeBytes: file.size,
        sizeMB: Math.round((file.size / (1024 * 1024)) * 10) / 10,
        storageType: 'opfs',
      };
    } catch {
      // Fall through to IndexedDB blob cache
    }
  }

  // IndexedDB fallback for browsers without OPFS writable stream support
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(MODEL_STORE, 'readwrite');
    tx.objectStore(MODEL_STORE).put({ fileName: file.name, blob: file }, 'active_model');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  onProgress?.(100);
  return {
    fileName: file.name,
    sizeBytes: file.size,
    sizeMB: Math.round((file.size / (1024 * 1024)) * 10) / 10,
    storageType: 'indexeddb',
  };
}

export async function getLocalGemmaModelBlob(expectedName?: string | null): Promise<{
  fileName: string;
  blob: Blob;
  storageType: 'opfs' | 'indexeddb';
} | null> {
  if (typeof navigator !== 'undefined' && navigator.storage && 'getDirectory' in navigator.storage) {
    try {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle(OPFS_MODEL_DIR, { create: false });
      if (expectedName) {
        try {
          const handle = await dir.getFileHandle(expectedName);
          const file = await handle.getFile();
          return { fileName: file.name, blob: file, storageType: 'opfs' };
        } catch {
          // fallback to scanning dir
        }
      }
      for await (const [name, handle] of (dir as unknown as AsyncIterable<[string, FileSystemHandle]>)) {
        if (handle.kind === 'file') {
          const file = await (handle as FileSystemFileHandle).getFile();
          return { fileName: name, blob: file, storageType: 'opfs' };
        }
      }
    } catch {
      // directory not created yet
    }
  }

  try {
    const db = await openDB();
    const record = await new Promise<{ fileName: string; blob: Blob } | undefined>((resolve, reject) => {
      const tx = db.transaction(MODEL_STORE, 'readonly');
      const req = tx.objectStore(MODEL_STORE).get('active_model');
      req.onsuccess = () => resolve(req.result as { fileName: string; blob: Blob } | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (record?.blob) {
      return { fileName: record.fileName, blob: record.blob, storageType: 'indexeddb' };
    }
  } catch {
    // ignore
  }
  return null;
}

export async function deleteLocalGemmaModelCache(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.storage && 'getDirectory' in navigator.storage) {
    try {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry(OPFS_MODEL_DIR, { recursive: true });
    } catch {
      // ignore
    }
  }
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MODEL_STORE, 'readwrite');
      tx.objectStore(MODEL_STORE).delete('active_model');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

// ============================================================================
// Portable Snapshot Import / Export Helpers (J Command OS hub_items compatible)
// ============================================================================

export function buildHubItemsExport(captures: CaptureItem[]): HubItemExport[] {
  return captures
    .filter((c) => !c.deletedAt)
    .map((c) => ({
      id: c.id,
      title: c.title,
      category: c.category,
      status: c.status,
      updated_at: c.updatedAt,
      pinned_now: c.pinnedNow,
      bullets: c.cleanedBullets.length > 0 ? c.cleanedBullets : undefined,
    }));
}

export function buildFullBackupSnapshot(state: PersistedAppState): string {
  const payload = {
    schema: 'j_phone_agent_snapshot_v1',
    exported_at: new Date().toISOString(),
    primary_writer: state.backendsConfig.primary_writer,
    secondary: state.backendsConfig.secondary,
    backends_config: state.backendsConfig,
    doordash_settings: state.doordashSettings,
    joke_cards: state.jokeCards,
    cloud_settings: state.cloudSettings,
    connectors: state.connectors.map(({ credentialHint: _hint, ...rest }) => rest),
    skills: state.skills,
    captures: state.captures,
    hub_items: buildHubItemsExport(state.captures),
  };
  return JSON.stringify(payload, null, 2);
}

function normalizeCategory(raw: unknown): CategoryTag {
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/^#/, '').trim().toLowerCase();
    const match = ALL_CATEGORIES.find((c) => c.toLowerCase() === cleaned);
    if (match) return match;
  }
  return 'Idea';
}

function normalizeStatus(raw: unknown): ItemStatus {
  if (raw === 'waiting' || raw === 'done' || raw === 'open') return raw;
  return 'open';
}

export function mergeImportedSnapshot(
  current: PersistedAppState,
  rawJson: string
): { nextState: PersistedAppState; importedCount: number; updatedBackends: boolean } {
  const parsed = JSON.parse(rawJson) as Record<string, unknown>;
  const existingMap = new Map<string, CaptureItem>(current.captures.map((c) => [c.id, c]));
  let importedCount = 0;

  // Case 1: Full J Phone Agent backup containing captures[]
  if (Array.isArray(parsed.captures)) {
    for (const raw of parsed.captures as Array<Record<string, unknown>>) {
      const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id : `imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const item: CaptureItem = {
        id,
        title: typeof raw.title === 'string' && raw.title.trim() ? raw.title : 'Imported Note',
        rawText: typeof raw.rawText === 'string' ? raw.rawText : typeof raw.title === 'string' ? raw.title : '',
        cleanedBullets: Array.isArray(raw.cleanedBullets)
          ? raw.cleanedBullets.map(String)
          : [],
        comedyPunchup: raw.comedyPunchup as CaptureItem['comedyPunchup'],
        category: normalizeCategory(raw.category),
        status: normalizeStatus(raw.status),
        pinnedNow: Boolean(raw.pinnedNow),
        aiModeUsed: (raw.aiModeUsed as CaptureItem['aiModeUsed']) || 'manual',
        createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
        deletedAt: typeof raw.deletedAt === 'string' ? raw.deletedAt : null,
      };
      existingMap.set(id, item);
      importedCount += 1;
    }
  } else {
    // Case 2: J Command OS hub_items array (either root array or { hub_items: [...] })
    const hubItemsRaw = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed.hub_items)
        ? parsed.hub_items
        : null;

    if (!hubItemsRaw) {
      throw new Error('JSON must contain "captures" or "hub_items" array.');
    }

    for (const raw of hubItemsRaw as Array<Record<string, unknown>>) {
      const id =
        typeof raw.id === 'string' && raw.id.trim()
          ? raw.id
          : `hub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const prev = existingMap.get(id);
      const updatedAt =
        typeof raw.updated_at === 'string'
          ? raw.updated_at
          : typeof raw.updatedAt === 'string'
            ? raw.updatedAt
            : new Date().toISOString();
      const bullets = Array.isArray(raw.bullets)
        ? raw.bullets.map(String)
        : prev?.cleanedBullets ?? [];
      const cat = normalizeCategory(raw.category);
      const item: CaptureItem = {
        id,
        title: typeof raw.title === 'string' && raw.title.trim() ? raw.title : prev?.title ?? 'Imported Hub Item',
        rawText: prev?.rawText || bullets.join('. ') || String(raw.title ?? ''),
        cleanedBullets: bullets,
        comedyPunchup: prev?.comedyPunchup,
        category: cat,
        status: normalizeStatus(raw.status),
        pinnedNow: typeof raw.pinned_now === 'boolean' ? raw.pinned_now : cat === 'Now' || prev?.pinnedNow || false,
        aiModeUsed: prev?.aiModeUsed ?? 'manual',
        createdAt: prev?.createdAt ?? updatedAt,
        updatedAt,
        deletedAt: null,
      };
      existingMap.set(id, item);
      importedCount += 1;
    }
  }

  let nextBackends = current.backendsConfig;
  let updatedBackends = false;
  if (
    parsed.backends_config &&
    typeof parsed.backends_config === 'object' &&
    'backends' in (parsed.backends_config as Record<string, unknown>)
  ) {
    nextBackends = parsed.backends_config as PortableBackendsConfig;
    updatedBackends = true;
  }

  const nextCaptures = Array.from(existingMap.values()).sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );

  return {
    nextState: {
      ...current,
      captures: nextCaptures,
      backendsConfig: nextBackends,
      doordashSettings:
        parsed.doordash_settings && typeof parsed.doordash_settings === 'object'
          ? { ...current.doordashSettings, ...(parsed.doordash_settings as Partial<DoorDashSettings>) }
          : current.doordashSettings,
      jokeCards: Array.isArray(parsed.joke_cards)
        ? (parsed.joke_cards as JokeCard[])
        : current.jokeCards,
      cloudSettings:
        parsed.cloud_settings && typeof parsed.cloud_settings === 'object'
          ? { ...current.cloudSettings, ...(parsed.cloud_settings as Partial<CloudAgentSettings>) }
          : current.cloudSettings,
      connectors: Array.isArray(parsed.connectors)
        ? (parsed.connectors as ConnectorItem[])
        : current.connectors,
      skills: Array.isArray(parsed.skills)
        ? (parsed.skills as AgentSkill[])
        : current.skills,
    },
    importedCount,
    updatedBackends,
  };
}
