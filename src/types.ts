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

export type TabId = 'hub' | 'talk' | 'capture' | 'connect' | 'tools' | 'triggers' | 'handoff' | 'history';

export type ConnectSubTab = 'connectors' | 'skills' | 'triggers' | 'handoff';

export type ToolSubTab = 'doordash' | 'timer' | 'decision';

export type AgentTarget = 'phone' | 'cloud' | 'both';

export type AiProviderId =
  | 'gemma-edge-gpu'
  | 'gemma-loopback'
  | 'chrome-ai'
  | 'edge-gallery'
  | 'local-rules'
  | 'gemini-cloud'
  | 'cloud-custom';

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
  preferredProvider: Exclude<AiProviderId, 'gemini-cloud' | 'cloud-custom'> | 'auto';
  loopbackUrl: string;
  loopbackModel: string;
  maxTokens: number;
  temperature: number;
  thinkingEnabled: boolean;
  cachedModelName: string | null;
  cachedModelSizeMB: number | null;
  wasmPath: string;
}

export type ConnectorCategory =
  | 'cloud-ai'
  | 'productivity'
  | 'mcp'
  | 'webhook'
  | 'device'
  | 'custom';

export type ConnectorAuthType =
  | 'none'
  | 'api-key'
  | 'bearer'
  | 'oauth-bridge'
  | 'local-loopback';

export interface ConnectorItem {
  id: string;
  name: string;
  category: ConnectorCategory;
  description: string;
  status: 'connected' | 'disconnected' | 'error';
  enabled: boolean;
  endpointUrl?: string;
  authType: ConnectorAuthType;
  credentialHint?: string;
  capabilities: string[];
  agentScope: AgentTarget;
  lastTestedAt?: string | null;
  lastTestNote?: string | null;
  builtIn?: boolean;
}

export type SkillCategory =
  | 'voice'
  | 'productivity'
  | 'comedy'
  | 'doordash'
  | 'research'
  | 'automation'
  | 'custom';

export interface AgentSkill {
  id: string;
  name: string;
  slug: string;
  description: string;
  instructions: string;
  triggers: string[];
  targetAgent: AgentTarget;
  enabled: boolean;
  requiredConnectors?: string[];
  category: SkillCategory;
  builtIn?: boolean;
  updatedAt: string;
}

export interface CloudAgentSettings {
  enabled: boolean;
  provider: 'gemini-cloud' | 'openai-compatible';
  model: string;
  customEndpointUrl: string;
  voiceName: string;
  voiceRate: number;
  autoSpeakReplies: boolean;
  handsFreeLoop: boolean;
  defaultTarget: AgentTarget;
  includeNowContext: boolean;
  includeActiveSkills: boolean;
}

export interface VoiceChatMessage {
  id: string;
  role: 'user' | 'assistant';
  agentTarget: 'phone' | 'cloud';
  text: string;
  providerLabel: string;
  latencyMs?: number;
  skillsApplied?: string[];
  connectorsUsed?: string[];
  suggestedActions?: AgentSuggestedAction[];
  timestamp: string;
  error?: boolean;
}

export interface PersistedAppState {
  version: number;
  captures: CaptureItem[];
  backendsConfig: PortableBackendsConfig;
  doordashSettings: DoorDashSettings;
  jokeCards: JokeCard[];
  gemmaSettings: GemmaRuntimeSettings;
  cloudSettings: CloudAgentSettings;
  connectors: ConnectorItem[];
  skills: AgentSkill[];
  voiceHistory: VoiceChatMessage[];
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
      payload: { tab: TabId; tool?: ToolSubTab; tag?: CategoryTag; connectTab?: ConnectSubTab };
    }
  | {
      type: 'trigger_connector';
      label: string;
      payload: { connectorId: string; text: string };
    };

export interface AgentCommandResult {
  reply: string;
  provider: AiProviderId;
  providerLabel: string;
  suggestedActions: AgentSuggestedAction[];
  gemmaTurnPrompt: string;
  latencyMs: number;
  skillsApplied?: string[];
  connectorsUsed?: string[];
  interactionId?: string;
}
