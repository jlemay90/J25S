export type CategoryTag = 'Now' | 'Idea' | 'Comedy' | 'DoorDash' | 'Tech' | 'Handoff';

export const ALL_CATEGORIES: CategoryTag[] = [
  'Now',
  'Idea',
  'Comedy',
  'DoorDash',
  'Tech',
  'Handoff',
];

export type ItemStatus = 'open' | 'waiting' | 'done';

export type TabId = 'hub' | 'capture' | 'tools' | 'triggers' | 'handoff' | 'history';

export type ToolSubTab = 'doordash' | 'timer' | 'decision';

export type AiProviderId =
  | 'gemma-edge-gpu'
  | 'gemma-loopback'
  | 'chrome-ai'
  | 'edge-gallery'
  | 'local-rules';

export interface ComedyPunchup {
  setup: string;
  tags: string[];
  callbackIdea?: string;
}

export interface CaptureItem {
  id: string;
  title: string;
  rawText: string;
  cleanedBullets: string[];
  comedyPunchup?: ComedyPunchup;
  category: CategoryTag;
  status: ItemStatus;
  pinnedNow: boolean;
  aiModeUsed: AiProviderId | 'manual';
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface BackendDefinition {
  id: string;
  label: string;
  role: 'primary_writer' | 'secondary' | 'archive';
  transport: 'indexeddb_local' | 'json_snapshot' | 'clipboard_handoff' | 'loopback_http';
  schema: string;
  offline_capable: boolean;
  notes?: string;
}

export interface PortableBackendsConfig {
  version: string;
  updated_at: string;
  primary_writer: string;
  secondary: string;
  backends: Record<string, BackendDefinition>;
}

export interface DoorDashSettings {
  minDollarsPerMile: number;
  minNetHourly: number;
  gasCostPerMile: number;
}

export interface JokeCard {
  id: string;
  premise: string;
  bullets: string[];
  estSeconds: number;
  captureId?: string;
}

export interface GemmaRuntimeSettings {
  preferredProvider: AiProviderId | 'auto';
  loopbackUrl: string;
  loopbackModel: string;
  maxTokens: number;
  temperature: number;
  thinkingEnabled: boolean;
  cachedModelName: string | null;
  cachedModelSizeMB: number | null;
  wasmPath: string;
}

export interface PersistedAppState {
  version: number;
  captures: CaptureItem[];
  backendsConfig: PortableBackendsConfig;
  doordashSettings: DoorDashSettings;
  jokeCards: JokeCard[];
  gemmaSettings: GemmaRuntimeSettings;
  lastBackupAt: string | null;
}

export interface HubItemExport {
  id: string;
  title: string;
  category: CategoryTag;
  status: ItemStatus;
  updated_at: string;
  pinned_now?: boolean;
  bullets?: string[];
}

export type AgentSuggestedAction =
  | {
      type: 'create_capture';
      label: string;
      payload: {
        title: string;
        rawText: string;
        cleanedBullets: string[];
        category: CategoryTag;
        pinnedNow: boolean;
      };
    }
  | {
      type: 'pin_now';
      label: string;
      payload: { itemId: string; pinned: boolean };
    }
  | {
      type: 'set_status';
      label: string;
      payload: { itemId: string; status: ItemStatus };
    }
  | {
      type: 'open_doordash_calc';
      label: string;
      payload: { payout: number; miles: number; minutes: number };
    }
  | {
      type: 'navigate';
      label: string;
      payload: { tab: TabId; tool?: ToolSubTab; tag?: CategoryTag };
    };

export interface AgentCommandResult {
  reply: string;
  provider: AiProviderId;
  providerLabel: string;
  suggestedActions: AgentSuggestedAction[];
  gemmaTurnPrompt: string;
  latencyMs: number;
}
