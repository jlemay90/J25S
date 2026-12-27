import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Cpu,
  FileUp,
  Globe,
  KeyRound,
  Layers,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Share,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  Wand2,
  Webhook,
  X,
  Zap,
} from 'lucide-react';
import {
  AgentSkill,
  AgentTarget,
  CaptureItem,
  CloudAgentSettings,
  ConnectorAuthType,
  ConnectorCategory,
  ConnectorItem,
  ConnectSubTab,
  GemmaRuntimeSettings,
  PortableBackendsConfig,
  SkillCategory,
} from '../types';
import { GemmaRuntimeStatus } from '../lib/gemmaRuntime';
import { CloudAgentServerStatus, testConnectorConnection } from '../lib/cloudAgent';
import {
  getConnectorSecret,
  getLocalCloudApiKey,
  maskSecretHint,
  removeConnectorSecret,
  setConnectorSecret,
  setLocalCloudApiKey,
} from '../lib/secrets';
import { MacroDroidView } from './MacroDroidView';
import { HandoffView } from './HandoffView';

interface ConnectViewProps {
  activeSubTab: ConnectSubTab;
  onSelectSubTab: (tab: ConnectSubTab) => void;
  connectors: ConnectorItem[];
  onUpdateConnectors: (next: ConnectorItem[]) => void;
  skills: AgentSkill[];
  onUpdateSkills: (next: AgentSkill[]) => void;
  cloudSettings: CloudAgentSettings;
  onUpdateCloudSettings: (next: CloudAgentSettings) => void;
  cloudServerStatus: CloudAgentServerStatus;
  onRefreshCloudStatus: () => Promise<void>;
  // Existing sub-views
  captures: CaptureItem[];
  backendsConfig: PortableBackendsConfig;
  gemmaSettings: GemmaRuntimeSettings;
  gemmaStatus: GemmaRuntimeStatus;
  onTestRoute: (queryString: string) => void;
  onTrySkillInTalk: (skill: AgentSkill) => void;
  onOpenGemmaDrawer: () => void;
  onNotify: (msg: string) => void;
}

const CONNECTOR_CATEGORIES: Array<{ id: ConnectorCategory | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'cloud-ai', label: 'Cloud AI' },
  { id: 'mcp', label: 'MCP' },
  { id: 'webhook', label: 'Webhooks' },
  { id: 'productivity', label: 'Productivity' },
  { id: 'device', label: 'Device' },
  { id: 'custom', label: 'Custom' },
];

const SKILL_CATEGORIES: Array<{ id: SkillCategory | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'voice', label: 'Voice' },
  { id: 'productivity', label: 'Productivity' },
  { id: 'doordash', label: 'DoorDash' },
  { id: 'comedy', label: 'Comedy' },
  { id: 'research', label: 'Research' },
  { id: 'automation', label: 'Automation' },
  { id: 'custom', label: 'Custom' },
];

function parseSkillMarkdown(raw: string): {
  name: string;
  description: string;
  instructions: string;
} {
  const trimmed = raw.trim();
  const fmMatch = trimmed.match(/^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/);
  if (fmMatch) {
    const frontmatter = fmMatch[1];
    const body = fmMatch[2].trim();
    const nameMatch = frontmatter.match(/^name:\s*["']?(.+?)["']?\s*$/m);
    const descMatch = frontmatter.match(/^description:\s*["']?(.+?)["']?\s*$/m);
    return {
      name: nameMatch?.[1]?.trim() || 'Imported Skill',
      description: descMatch?.[1]?.trim() || 'Imported from SKILL.md',
      instructions: body || trimmed,
    };
  }
  const headingMatch = trimmed.match(/^#\s+(.+)$/m);
  return {
    name: headingMatch?.[1]?.trim() || 'Custom Skill',
    description: 'Imported markdown skill instructions',
    instructions: trimmed,
  };
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'custom-skill'
  );
}

/**
 * Light-dismiss fallback for native <dialog closedby="any"> on browsers without closedBy support (e.g. Safari).
 */
function useDialogLightDismiss(
  dialogRef: React.RefObject<HTMLDialogElement | null>,
  onDismiss: () => void
) {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if ('closedBy' in HTMLDialogElement.prototype) return;

    const outside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
      );
    };
    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = outside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && outside(e)) {
        dialog.close();
        onDismiss();
      }
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, [dialogRef, onDismiss]);
}

export const ConnectView: React.FC<ConnectViewProps> = ({
  activeSubTab,
  onSelectSubTab,
  connectors,
  onUpdateConnectors,
  skills,
  onUpdateSkills,
  cloudSettings,
  onUpdateCloudSettings,
  cloudServerStatus,
  onRefreshCloudStatus,
  captures,
  backendsConfig,
  gemmaSettings,
  gemmaStatus,
  onTestRoute,
  onTrySkillInTalk,
  onOpenGemmaDrawer,
  onNotify,
}) => {
  // ---------------- Cloud Settings Local Vault State ----------------
  const [cloudKeyInput, setCloudKeyInput] = useState('');
  const [cloudKeyHint, setCloudKeyHint] = useState(() => maskSecretHint(getLocalCloudApiKey()));
  const [availableVoices, setAvailableVoices] = useState<string[]>([]);
  const [testingCloud, setTestingCloud] = useState(false);
  const [cloudTestNote, setCloudTestNote] = useState<string | null>(null);

  // ---------------- Connectors UI State ----------------
  const [connFilter, setConnFilter] = useState<ConnectorCategory | 'all'>('all');
  const [testingConnId, setTestingConnId] = useState<string | null>(null);
  const connectorDialogRef = useRef<HTMLDialogElement | null>(null);
  const [editingConnId, setEditingConnId] = useState<string | null>(null);
  const [connName, setConnName] = useState('');
  const [connCategory, setConnCategory] = useState<ConnectorCategory>('mcp');
  const [connDescription, setConnDescription] = useState('');
  const [connEndpoint, setConnEndpoint] = useState('');
  const [connAuthType, setConnAuthType] = useState<ConnectorAuthType>('bearer');
  const [connSecretInput, setConnSecretInput] = useState('');
  const [connCapabilities, setConnCapabilities] = useState('');
  const [connScope, setConnScope] = useState<AgentTarget>('cloud');

  // ---------------- Skills UI State ----------------
  const [skillFilter, setSkillFilter] = useState<SkillCategory | 'all'>('all');
  const [skillSearch, setSkillSearch] = useState('');
  const [expandedSkillId, setExpandedSkillId] = useState<string | null>(null);
  const skillDialogRef = useRef<HTMLDialogElement | null>(null);
  const skillFileRef = useRef<HTMLInputElement | null>(null);
  const [editingSkillId, setEditingSkillId] = useState<string | null>(null);
  const [skillName, setSkillName] = useState('');
  const [skillCategory, setSkillCategory] = useState<SkillCategory>('custom');
  const [skillTarget, setSkillTarget] = useState<AgentTarget>('both');
  const [skillDescription, setSkillDescription] = useState('');
  const [skillInstructions, setSkillInstructions] = useState('');
  const [skillTriggers, setSkillTriggers] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const loadVoices = () => {
      const names = window.speechSynthesis
        .getVoices()
        .filter((v) => v.lang.toLowerCase().startsWith('en'))
        .map((v) => v.name);
      setAvailableVoices(Array.from(new Set(names)).slice(0, 20));
    };
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  const closeConnectorDialog = () => {
    connectorDialogRef.current?.close();
    setEditingConnId(null);
    setConnSecretInput('');
  };

  const closeSkillDialog = () => {
    skillDialogRef.current?.close();
    setEditingSkillId(null);
  };

  useDialogLightDismiss(connectorDialogRef, () => {
    setEditingConnId(null);
    setConnSecretInput('');
  });
  useDialogLightDismiss(skillDialogRef, () => {
    setEditingSkillId(null);
  });

  // ---------------- Connector Handlers ----------------
  const openAddConnector = () => {
    setEditingConnId(null);
    setConnName('');
    setConnCategory('mcp');
    setConnDescription('');
    setConnEndpoint('');
    setConnAuthType('bearer');
    setConnSecretInput('');
    setConnCapabilities('Tool calls, Live context');
    setConnScope('cloud');
    connectorDialogRef.current?.showModal();
  };

  const openEditConnector = (conn: ConnectorItem) => {
    setEditingConnId(conn.id);
    setConnName(conn.name);
    setConnCategory(conn.category);
    setConnDescription(conn.description);
    setConnEndpoint(conn.endpointUrl ?? '');
    setConnAuthType(conn.authType);
    setConnSecretInput('');
    setConnCapabilities(conn.capabilities.join(', '));
    setConnScope(conn.agentScope);
    connectorDialogRef.current?.showModal();
  };

  const handleSaveConnector = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = connName.trim();
    if (!trimmedName) return;

    const id = editingConnId ?? `conn-${Date.now()}`;
    const caps = connCapabilities
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    let credentialHint: string | undefined;
    if (connSecretInput.trim()) {
      credentialHint = setConnectorSecret(id, connSecretInput.trim());
    } else if (editingConnId) {
      credentialHint = connectors.find((c) => c.id === editingConnId)?.credentialHint;
    }

    if (editingConnId) {
      onUpdateConnectors(
        connectors.map((c) =>
          c.id === editingConnId
            ? {
                ...c,
                name: trimmedName,
                category: connCategory,
                description: connDescription.trim() || c.description,
                endpointUrl: connEndpoint.trim() || undefined,
                authType: connAuthType,
                credentialHint,
                capabilities: caps.length > 0 ? caps : c.capabilities,
                agentScope: connScope,
              }
            : c
        )
      );
      onNotify(`Updated connector: ${trimmedName}`);
    } else {
      const created: ConnectorItem = {
        id,
        name: trimmedName,
        category: connCategory,
        description: connDescription.trim() || 'Custom external connector.',
        status: connEndpoint.trim() ? 'connected' : 'disconnected',
        enabled: true,
        endpointUrl: connEndpoint.trim() || undefined,
        authType: connAuthType,
        credentialHint,
        capabilities: caps.length > 0 ? caps : ['Custom action'],
        agentScope: connScope,
        lastTestedAt: null,
        lastTestNote: connEndpoint.trim() ? 'Added — tap Test to verify endpoint' : 'Add endpoint URL',
        builtIn: false,
      };
      onUpdateConnectors([created, ...connectors]);
      onNotify(`Added connector: ${trimmedName}`);
    }

    closeConnectorDialog();
  };

  const handleTestConnector = async (conn: ConnectorItem) => {
    if (conn.id === 'conn-gemma-edge') {
      onOpenGemmaDrawer();
      return;
    }
    setTestingConnId(conn.id);
    try {
      const result = await testConnectorConnection(conn);
      const nowIso = new Date().toISOString();
      onUpdateConnectors(
        connectors.map((c) =>
          c.id === conn.id
            ? {
                ...c,
                status: result.ok ? 'connected' : 'error',
                enabled: result.ok ? true : c.enabled,
                lastTestedAt: nowIso,
                lastTestNote: result.message,
              }
            : c
        )
      );
      onNotify(`${conn.name}: ${result.message}`);
    } finally {
      setTestingConnId(null);
    }
  };

  const handleToggleConnector = (id: string, checked: boolean) => {
    onUpdateConnectors(
      connectors.map((c) => (c.id === id ? { ...c, enabled: checked } : c))
    );
  };

  const handleChangeConnectorScope = (id: string, scope: AgentTarget) => {
    onUpdateConnectors(
      connectors.map((c) => (c.id === id ? { ...c, agentScope: scope } : c))
    );
  };

  const handleDeleteConnector = (conn: ConnectorItem) => {
    removeConnectorSecret(conn.id);
    onUpdateConnectors(connectors.filter((c) => c.id !== conn.id));
    onNotify(`Removed connector: ${conn.name}`);
  };

  // ---------------- Cloud Settings Handlers ----------------
  const handleSaveCloudKey = async () => {
    const hint = setLocalCloudApiKey(cloudKeyInput);
    setCloudKeyHint(hint);
    setCloudKeyInput('');
    await onRefreshCloudStatus();
    // Sync Gemini Cloud connector status badge
    onUpdateConnectors(
      connectors.map((c) =>
        c.id === 'conn-gemini-cloud'
          ? {
              ...c,
              status: hint || cloudServerStatus.configured ? 'connected' : 'disconnected',
              credentialHint: hint || undefined,
              lastTestNote: hint
                ? 'Device-local API key saved (excluded from backups)'
                : cloudServerStatus.configured
                  ? 'Using server GEMINI_API_KEY'
                  : 'No API key configured',
            }
          : c
      )
    );
    onNotify(
      hint
        ? 'Saved Cloud API key to this device only (never included in JSON backups).'
        : 'Cleared device-local Cloud API key.'
    );
  };

  const handleTestCloudAgent = async () => {
    setTestingCloud(true);
    setCloudTestNote(null);
    try {
      await onRefreshCloudStatus();
      const geminiConn = connectors.find((c) => c.id === 'conn-gemini-cloud');
      if (cloudSettings.provider === 'openai-compatible') {
        if (!cloudSettings.customEndpointUrl.trim()) {
          setCloudTestNote('Enter an OpenAI-compatible endpoint URL first.');
          return;
        }
        const res = await testConnectorConnection({
          id: 'cloud-custom-test',
          name: 'Custom Cloud Agent',
          category: 'cloud-ai',
          description: '',
          status: 'disconnected',
          enabled: true,
          endpointUrl: cloudSettings.customEndpointUrl,
          authType: 'bearer',
          capabilities: [],
          agentScope: 'cloud',
        });
        setCloudTestNote(res.message);
      } else if (geminiConn) {
        const res = await testConnectorConnection(geminiConn);
        setCloudTestNote(res.message);
        onUpdateConnectors(
          connectors.map((c) =>
            c.id === 'conn-gemini-cloud'
              ? { ...c, status: res.ok ? 'connected' : 'disconnected', lastTestNote: res.message }
              : c
          )
        );
      }
    } finally {
      setTestingCloud(false);
    }
  };

  // ---------------- Skill Handlers ----------------
  const openAddSkill = () => {
    setEditingSkillId(null);
    setSkillName('');
    setSkillCategory('custom');
    setSkillTarget('both');
    setSkillDescription('');
    setSkillInstructions('');
    setSkillTriggers('');
    skillDialogRef.current?.showModal();
  };

  const openEditSkill = (skill: AgentSkill) => {
    setEditingSkillId(skill.id);
    setSkillName(skill.name);
    setSkillCategory(skill.category);
    setSkillTarget(skill.targetAgent);
    setSkillDescription(skill.description);
    setSkillInstructions(skill.instructions);
    setSkillTriggers(skill.triggers.join(', '));
    skillDialogRef.current?.showModal();
  };

  const handleSaveSkill = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = skillName.trim();
    const trimmedInstructions = skillInstructions.trim();
    if (!trimmedName || !trimmedInstructions) return;

    const triggers = skillTriggers
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const nowIso = new Date().toISOString();

    if (editingSkillId) {
      onUpdateSkills(
        skills.map((s) =>
          s.id === editingSkillId
            ? {
                ...s,
                name: trimmedName,
                slug: slugify(trimmedName),
                category: skillCategory,
                targetAgent: skillTarget,
                description: skillDescription.trim() || s.description,
                instructions: trimmedInstructions,
                triggers: triggers.length > 0 ? triggers : s.triggers,
                updatedAt: nowIso,
              }
            : s
        )
      );
      onNotify(`Updated skill: ${trimmedName}`);
    } else {
      const created: AgentSkill = {
        id: `skill-${Date.now()}`,
        name: trimmedName,
        slug: slugify(trimmedName),
        description: skillDescription.trim() || 'Custom agent skill instructions.',
        instructions: trimmedInstructions,
        triggers: triggers.length > 0 ? triggers : [trimmedName.toLowerCase()],
        targetAgent: skillTarget,
        enabled: true,
        category: skillCategory,
        builtIn: false,
        updatedAt: nowIso,
      };
      onUpdateSkills([created, ...skills]);
      onNotify(`Added skill: ${trimmedName}`);
    }

    closeSkillDialog();
  };

  const handleImportSkillFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const parsed = parseSkillMarkdown(reader.result);
        setEditingSkillId(null);
        setSkillName(parsed.name);
        setSkillCategory('custom');
        setSkillTarget('both');
        setSkillDescription(parsed.description);
        setSkillInstructions(parsed.instructions);
        setSkillTriggers(parsed.name.toLowerCase());
        skillDialogRef.current?.showModal();
        onNotify(`Loaded ${file.name} — review and save your skill.`);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const filteredConnectors = useMemo(
    () =>
      connFilter === 'all'
        ? connectors
        : connectors.filter((c) => c.category === connFilter),
    [connectors, connFilter]
  );

  const filteredSkills = useMemo(() => {
    const q = skillSearch.trim().toLowerCase();
    return skills.filter((s) => {
      if (skillFilter !== 'all' && s.category !== skillFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.triggers.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [skills, skillFilter, skillSearch]);

  const phoneSkillCount = skills.filter(
    (s) => s.enabled && (s.targetAgent === 'phone' || s.targetAgent === 'both')
  ).length;
  const cloudSkillCount = skills.filter(
    (s) => s.enabled && (s.targetAgent === 'cloud' || s.targetAgent === 'both')
  ).length;

  const renderConnectorIcon = (cat: ConnectorCategory) => {
    switch (cat) {
      case 'cloud-ai':
        return <Cloud className="h-4 w-4 text-sky-400" />;
      case 'mcp':
        return <Globe className="h-4 w-4 text-emerald-400" />;
      case 'webhook':
        return <Webhook className="h-4 w-4 text-amber-400" />;
      case 'device':
        return <Smartphone className="h-4 w-4 text-emerald-400" />;
      case 'productivity':
        return <Layers className="h-4 w-4 text-sky-400" />;
      default:
        return <Plug className="h-4 w-4 text-slate-300" />;
    }
  };

  return (
    <div className="space-y-4">
      {/* Top 4-Way Sub-Tab Switcher */}
      <div
        role="tablist"
        aria-label="Connect sections"
        className="grid grid-cols-4 gap-1.5 rounded-xl border border-[#242C37] bg-[#14181E] p-1"
      >
        {(
          [
            { id: 'connectors', label: 'Connectors', icon: Plug },
            { id: 'skills', label: 'Skills', icon: Wand2 },
            { id: 'triggers', label: 'Triggers', icon: Zap },
            { id: 'handoff', label: 'Handoff', icon: Share },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectSubTab(tab.id)}
              className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                active ? 'bg-sky-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ================= 1. CONNECTORS & CLOUD AGENT ================= */}
      {activeSubTab === 'connectors' && (
        <div className="space-y-4">
          {/* Cloud Agent & Voice Engine Card */}
          <section className="space-y-4 rounded-2xl border border-[#242C37] bg-[#14181E] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-500/30 bg-sky-500/12">
                  <Cloud className="h-5 w-5 text-sky-400" />
                </div>
                <div>
                  <h1 className="text-base font-semibold text-slate-100">
                    Cloud Agent &amp; Voice Engine
                  </h1>
                  <p className="text-xs text-slate-400">
                    Connect Gemini Cloud or an OpenAI-compatible backend for the Talk interface.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] font-medium ${
                    cloudServerStatus.configured || cloudKeyHint
                      ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300'
                      : 'border-amber-500/40 bg-amber-500/12 text-amber-200'
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {cloudServerStatus.configured
                    ? 'Server Key Ready'
                    : cloudKeyHint
                      ? `Local Key ${cloudKeyHint}`
                      : 'API Key Needed'}
                </span>
                <button
                  type="button"
                  onClick={() => void handleTestCloudAgent()}
                  disabled={testingCloud}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#242C37] bg-[#1B2129] px-3 text-xs font-semibold text-slate-200 hover:border-sky-500/50 disabled:opacity-40"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${testingCloud ? 'animate-spin' : ''}`} />
                  Test
                </button>
              </div>
            </div>

            {cloudTestNote && (
              <p
                role="status"
                className="rounded-xl border border-sky-500/30 bg-[#0B0D10] px-3.5 py-2 text-xs text-sky-200"
              >
                {cloudTestNote}
              </p>
            )}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label htmlFor="cloud-provider" className="block text-xs font-medium text-slate-400">
                  Cloud Agent Provider
                </label>
                <select
                  id="cloud-provider"
                  value={cloudSettings.provider}
                  onChange={(e) =>
                    onUpdateCloudSettings({
                      ...cloudSettings,
                      provider: e.target.value as CloudAgentSettings['provider'],
                    })
                  }
                  className="mt-1.5 min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-3 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                >
                  <option value="gemini-cloud">Google Gemini Cloud (Interactions API)</option>
                  <option value="openai-compatible">Custom OpenAI-Compatible Endpoint</option>
                </select>
              </div>

              <div>
                <label htmlFor="cloud-model" className="block text-xs font-medium text-slate-400">
                  Cloud Model
                </label>
                {cloudSettings.provider === 'gemini-cloud' ? (
                  <select
                    id="cloud-model"
                    value={cloudSettings.model}
                    onChange={(e) =>
                      onUpdateCloudSettings({ ...cloudSettings, model: e.target.value })
                    }
                    className="mt-1.5 min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-3 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                  >
                    {cloudServerStatus.availableModels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="cloud-model"
                    type="text"
                    value={cloudSettings.model}
                    onChange={(e) =>
                      onUpdateCloudSettings({ ...cloudSettings, model: e.target.value })
                    }
                    placeholder="e.g. gpt-4o-mini or llama-3.3-70b"
                    className="mt-1.5 min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-3 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                )}
              </div>

              {cloudSettings.provider === 'openai-compatible' && (
                <div className="md:col-span-2">
                  <label
                    htmlFor="cloud-custom-url"
                    className="block text-xs font-medium text-slate-400"
                  >
                    Custom Endpoint Base URL
                  </label>
                  <input
                    id="cloud-custom-url"
                    type="url"
                    value={cloudSettings.customEndpointUrl}
                    onChange={(e) =>
                      onUpdateCloudSettings({
                        ...cloudSettings,
                        customEndpointUrl: e.target.value,
                      })
                    }
                    placeholder="https://api.example.com/v1"
                    className="mt-1.5 min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-3 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                </div>
              )}

              {/* Device-Local BYOK API Key (Never exported) */}
              <div className="md:col-span-2">
                <label
                  htmlFor="cloud-byok-key"
                  className="flex items-center gap-1.5 text-xs font-medium text-slate-400"
                >
                  <KeyRound className="h-3.5 w-3.5 text-sky-400" />
                  Device-Local API Key (optional — overrides server env, excluded from JSON backups)
                </label>
                <div className="mt-1.5 flex gap-2">
                  <input
                    id="cloud-byok-key"
                    type="password"
                    autoComplete="off"
                    value={cloudKeyInput}
                    onChange={(e) => setCloudKeyInput(e.target.value)}
                    placeholder={
                      cloudKeyHint
                        ? `Saved on device (${cloudKeyHint}) — enter new key to replace`
                        : 'Paste Gemini or Cloud API key (stored only on this device)...'
                    }
                    className="min-h-[42px] min-w-0 flex-1 rounded-xl border border-[#242C37] bg-[#0B0D10] px-3 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveCloudKey()}
                    disabled={!cloudKeyInput.trim()}
                    className="min-h-[42px] shrink-0 rounded-xl bg-sky-500 px-3.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-40"
                  >
                    Save Key
                  </button>
                  {cloudKeyHint && (
                    <button
                      type="button"
                      onClick={() => {
                        setCloudKeyInput('');
                        setLocalCloudApiKey('');
                        setCloudKeyHint('');
                        onNotify('Cleared device-local Cloud API key.');
                      }}
                      className="min-h-[42px] shrink-0 rounded-xl border border-red-500/35 bg-red-500/10 px-3 text-xs font-medium text-red-300 hover:bg-red-500/20"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {/* Voice Playback Settings */}
              <div>
                <label
                  htmlFor="tts-voice-select"
                  className="flex items-center gap-1.5 text-xs font-medium text-slate-400"
                >
                  <Volume2 className="h-3.5 w-3.5 text-sky-400" />
                  Spoken Reply Voice
                </label>
                <select
                  id="tts-voice-select"
                  value={cloudSettings.voiceName}
                  onChange={(e) =>
                    onUpdateCloudSettings({ ...cloudSettings, voiceName: e.target.value })
                  }
                  className="mt-1.5 min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-3 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                >
                  <option value="auto">System Default Voice</option>
                  {availableVoices.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="tts-rate-range" className="flex items-center justify-between text-xs font-medium text-slate-400">
                  <span>Voice Speed</span>
                  <span className="font-mono text-sky-300 tabular-nums">
                    {cloudSettings.voiceRate.toFixed(2)}x
                  </span>
                </label>
                <input
                  id="tts-rate-range"
                  type="range"
                  min="0.85"
                  max="1.35"
                  step="0.05"
                  value={cloudSettings.voiceRate}
                  onChange={(e) =>
                    onUpdateCloudSettings({
                      ...cloudSettings,
                      voiceRate: parseFloat(e.target.value) || 1.05,
                    })
                  }
                  className="mt-3 w-full accent-sky-400"
                />
              </div>
            </div>

            {/* Context Injection Switches */}
            <div className="grid grid-cols-1 gap-2 border-t border-[#242C37]/80 pt-3 sm:grid-cols-2">
              <label
                htmlFor="cloud-ctx-now"
                className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#242C37] bg-[#0B0D10] px-3.5 py-2"
              >
                <span className="text-xs font-medium text-slate-200">
                  Share NOW cards with Cloud Agent
                </span>
                <input
                  id="cloud-ctx-now"
                  type="checkbox"
                  checked={cloudSettings.includeNowContext}
                  onChange={(e) =>
                    onUpdateCloudSettings({
                      ...cloudSettings,
                      includeNowContext: e.target.checked,
                    })
                  }
                  {...({ switch: '' } as Record<string, string>)}
                  className="j-switch"
                />
              </label>

              <label
                htmlFor="cloud-ctx-skills"
                className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#242C37] bg-[#0B0D10] px-3.5 py-2"
              >
                <span className="text-xs font-medium text-slate-200">
                  Inject enabled Skills into Cloud Agent
                </span>
                <input
                  id="cloud-ctx-skills"
                  type="checkbox"
                  checked={cloudSettings.includeActiveSkills}
                  onChange={(e) =>
                    onUpdateCloudSettings({
                      ...cloudSettings,
                      includeActiveSkills: e.target.checked,
                    })
                  }
                  {...({ switch: '' } as Record<string, string>)}
                  className="j-switch"
                />
              </label>
            </div>
          </section>

          {/* Connectors Header & Category Filter */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  Connected Integrations &amp; MCP Tools
                </h2>
                <p className="text-xs text-slate-400">
                  Wire local engines, Cloud APIs, MCP servers, and automation webhooks into Phone or Cloud agents.
                </p>
              </div>
              <button
                type="button"
                onClick={openAddConnector}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 active:scale-[0.98]"
              >
                <Plus className="h-4 w-4" />
                Add Connector
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {CONNECTOR_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setConnFilter(cat.id)}
                  className={`min-h-[34px] rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    connFilter === cat.id
                      ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                      : 'border-[#242C37] bg-[#14181E] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {filteredConnectors.map((conn) => {
                const isGemma = conn.id === 'conn-gemma-edge';
                const isCloud = conn.id === 'conn-gemini-cloud';
                const effectiveStatus = isGemma
                  ? 'connected'
                  : isCloud
                    ? cloudServerStatus.configured || cloudKeyHint
                      ? 'connected'
                      : 'disconnected'
                    : conn.status;

                return (
                  <article
                    key={conn.id}
                    className={`flex flex-col justify-between space-y-3 rounded-2xl border p-4 transition-colors ${
                      conn.enabled
                        ? 'border-[#242C37] bg-[#14181E]'
                        : 'border-[#242C37]/60 bg-[#14181E]/55 opacity-80'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#242C37] bg-[#0B0D10]">
                            {renderConnectorIcon(conn.category)}
                          </div>
                          <div className="min-w-0">
                            <h3 className="truncate text-sm font-semibold text-slate-100">
                              {conn.name}
                            </h3>
                            <p className="font-mono text-[11px] text-slate-400">
                              <span
                                className={
                                  effectiveStatus === 'connected'
                                    ? 'text-emerald-300'
                                    : effectiveStatus === 'error'
                                      ? 'text-red-300'
                                      : 'text-amber-300'
                                }
                              >
                                {effectiveStatus === 'connected'
                                  ? 'Connected'
                                  : effectiveStatus === 'error'
                                    ? 'Error'
                                    : 'Setup Needed'}
                              </span>{' '}
                              · {conn.category}
                              {conn.credentialHint ? ` · ${conn.credentialHint}` : ''}
                            </p>
                          </div>
                        </div>

                        <label className="flex shrink-0 cursor-pointer items-center">
                          <span className="visually-hidden">Enable {conn.name}</span>
                          <input
                            type="checkbox"
                            checked={conn.enabled}
                            onChange={(e) => handleToggleConnector(conn.id, e.target.checked)}
                            {...({ switch: '' } as Record<string, string>)}
                            className="j-switch"
                          />
                        </label>
                      </div>

                      <p className="text-xs leading-relaxed text-slate-400">{conn.description}</p>

                      {conn.endpointUrl && (
                        <p className="truncate rounded-lg border border-[#242C37] bg-[#0B0D10] px-2.5 py-1.5 font-mono text-[11px] text-sky-300">
                          {conn.endpointUrl}
                        </p>
                      )}

                      <div className="flex flex-wrap gap-1.5">
                        {conn.capabilities.map((cap) => (
                          <span
                            key={cap}
                            className="rounded-md border border-[#242C37] bg-[#0B0D10] px-2 py-0.5 text-[10px] font-medium text-slate-300"
                          >
                            {cap}
                          </span>
                        ))}
                      </div>

                      {conn.lastTestNote && (
                        <p className="font-mono text-[11px] text-slate-500">
                          {isGemma ? gemmaStatus.badgeText : conn.lastTestNote}
                        </p>
                      )}
                    </div>

                    {/* Footer: Agent Scope + Configure / Test */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#242C37]/70 pt-3">
                      <div className="flex items-center gap-1 rounded-lg border border-[#242C37] bg-[#0B0D10] p-0.5">
                        {(['phone', 'cloud', 'both'] as AgentTarget[]).map((sc) => (
                          <button
                            key={sc}
                            type="button"
                            onClick={() => handleChangeConnectorScope(conn.id, sc)}
                            className={`min-h-[28px] rounded-md px-2 text-[11px] font-medium capitalize transition-colors ${
                              conn.agentScope === sc
                                ? 'bg-[#1B2129] text-sky-300'
                                : 'text-slate-500 hover:text-slate-300'
                            }`}
                          >
                            {sc}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {isGemma ? (
                          <button
                            type="button"
                            onClick={onOpenGemmaDrawer}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20"
                          >
                            <Cpu className="h-3.5 w-3.5" />
                            Edge Engine
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditConnector(conn)}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#242C37] bg-[#1B2129] px-2.5 text-xs font-medium text-slate-200 hover:border-sky-500/50"
                            >
                              <Settings2 className="h-3.5 w-3.5" />
                              Configure
                            </button>
                            <button
                              type="button"
                              disabled={testingConnId === conn.id}
                              onClick={() => void handleTestConnector(conn)}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 text-xs font-medium text-sky-200 hover:bg-sky-500/20 disabled:opacity-40"
                            >
                              {testingConnId === conn.id ? (
                                <Sparkles className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Play className="h-3 w-3" />
                              )}
                              Test
                            </button>
                          </>
                        )}
                        {!conn.builtIn && (
                          <button
                            type="button"
                            aria-label={`Delete ${conn.name}`}
                            onClick={() => handleDeleteConnector(conn)}
                            className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg text-slate-500 hover:bg-red-500/15 hover:text-red-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* ================= 2. SKILLS LIBRARY ================= */}
      {activeSubTab === 'skills' && (
        <div className="space-y-4">
          <section className="space-y-3 rounded-2xl border border-[#242C37] bg-[#14181E] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h1 className="text-base font-semibold text-slate-100">
                  Agent Skills &amp; Playbooks
                </h1>
                <p className="mt-0.5 text-xs text-slate-400">
                  Enabled skills are automatically injected into your Phone Agent and Cloud Agent whenever you speak or type.
                </p>
                <p className="mt-1.5 font-mono text-[11px] text-sky-300 tabular-nums">
                  {phoneSkillCount} active on Phone · {cloudSkillCount} active on Cloud
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={skillFileRef}
                  type="file"
                  accept=".md,.markdown,.txt"
                  onChange={handleImportSkillFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => skillFileRef.current?.click()}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#242C37] bg-[#1B2129] px-3.5 text-xs font-semibold text-slate-100 hover:border-sky-500/50"
                >
                  <FileUp className="h-3.5 w-3.5 text-sky-400" />
                  Import SKILL.md
                </button>
                <button
                  type="button"
                  onClick={openAddSkill}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 active:scale-[0.98]"
                >
                  <Plus className="h-4 w-4" />
                  New Skill
                </button>
              </div>
            </div>

            {/* Search + Category Filters */}
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <label htmlFor="skills-search-input" className="visually-hidden">
                  Search skills
                </label>
                <input
                  id="skills-search-input"
                  type="search"
                  value={skillSearch}
                  onChange={(e) => setSkillSearch(e.target.value)}
                  placeholder="Search skills or trigger phrases..."
                  className="min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {SKILL_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSkillFilter(cat.id)}
                  className={`min-h-[34px] rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    skillFilter === cat.id
                      ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                      : 'border-[#242C37] bg-[#0B0D10] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </section>

          {/* Skills Grid */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {filteredSkills.map((skill) => {
              const isExpanded = expandedSkillId === skill.id;
              return (
                <article
                  key={skill.id}
                  className={`flex flex-col justify-between space-y-3 rounded-2xl border p-4 transition-colors ${
                    skill.enabled
                      ? 'border-[#242C37] bg-[#14181E]'
                      : 'border-[#242C37]/60 bg-[#14181E]/55 opacity-80'
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h2 className="text-sm font-semibold text-slate-100">{skill.name}</h2>
                          <span
                            className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase ${
                              skill.targetAgent === 'phone'
                                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                                : skill.targetAgent === 'cloud'
                                  ? 'border-sky-500/35 bg-sky-500/10 text-sky-300'
                                  : 'border-slate-600 bg-[#1B2129] text-slate-200'
                            }`}
                          >
                            {skill.targetAgent}
                          </span>
                        </div>
                        <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                          /{skill.slug} · {skill.category}
                        </p>
                      </div>

                      <label className="flex shrink-0 cursor-pointer items-center">
                        <span className="visually-hidden">Enable {skill.name}</span>
                        <input
                          type="checkbox"
                          checked={skill.enabled}
                          onChange={(e) =>
                            onUpdateSkills(
                              skills.map((s) =>
                                s.id === skill.id ? { ...s, enabled: e.target.checked } : s
                              )
                            )
                          }
                          {...({ switch: '' } as Record<string, string>)}
                          className="j-switch"
                        />
                      </label>
                    </div>

                    <p className="text-xs leading-relaxed text-slate-300">{skill.description}</p>

                    {skill.triggers.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {skill.triggers.map((tr) => (
                          <span
                            key={tr}
                            className="rounded-md border border-[#242C37] bg-[#0B0D10] px-2 py-0.5 font-mono text-[10px] text-sky-300"
                          >
                            &ldquo;{tr}&rdquo;
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="rounded-xl border border-[#242C37] bg-[#0B0D10] p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] uppercase tracking-wide text-slate-500">
                          Prompt Instructions
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSkillId(isExpanded ? null : skill.id)
                          }
                          className="text-[11px] font-medium text-sky-400 hover:text-sky-300"
                        >
                          {isExpanded ? 'Collapse' : 'Expand'}
                        </button>
                      </div>
                      <p
                        className={`mt-1 text-xs leading-relaxed text-slate-400 ${
                          isExpanded ? 'whitespace-pre-wrap' : 'line-clamp-2'
                        }`}
                      >
                        {skill.instructions}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#242C37]/70 pt-3">
                    <button
                      type="button"
                      onClick={() => onTrySkillInTalk(skill)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-3 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20"
                    >
                      <Play className="h-3 w-3" />
                      Try in Talk
                    </button>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditSkill(skill)}
                        className="min-h-[34px] rounded-lg border border-[#242C37] bg-[#1B2129] px-2.5 text-xs font-medium text-slate-200 hover:border-sky-500/50"
                      >
                        Edit
                      </button>
                      {!skill.builtIn && (
                        <button
                          type="button"
                          aria-label={`Delete ${skill.name}`}
                          onClick={() => {
                            onUpdateSkills(skills.filter((s) => s.id !== skill.id));
                            onNotify(`Deleted skill: ${skill.name}`);
                          }}
                          className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg text-slate-500 hover:bg-red-500/15 hover:text-red-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* ================= 3. MACRODROID TRIGGERS ================= */}
      {activeSubTab === 'triggers' && (
        <MacroDroidView onTestRoute={onTestRoute} onNotify={onNotify} />
      )}

      {/* ================= 4. CROSS-AGENT HANDOFF ================= */}
      {activeSubTab === 'handoff' && (
        <HandoffView
          captures={captures}
          backendsConfig={backendsConfig}
          gemmaSettings={gemmaSettings}
          gemmaStatus={gemmaStatus}
          onNotify={onNotify}
        />
      )}

      {/* ================= NATIVE <dialog>: ADD / EDIT CONNECTOR ================= */}
      <dialog
        ref={connectorDialogRef}
        aria-labelledby="connector-dialog-title"
        {...({ closedby: 'any' } as Record<string, string>)}
        className="m-auto w-[calc(100%-1.5rem)] max-w-lg rounded-2xl border border-[#242C37] bg-[#14181E] p-0 text-slate-100 shadow-2xl"
      >
        <form onSubmit={handleSaveConnector} className="flex max-h-[88dvh] flex-col">
          <div className="flex items-center justify-between border-b border-[#242C37] px-5 py-4">
            <h1 id="connector-dialog-title" className="text-base font-semibold text-slate-100">
              {editingConnId ? 'Configure Connector' : 'Add New Connector'}
            </h1>
            <button
              type="button"
              onClick={closeConnectorDialog}
              aria-label="Close connector dialog"
              className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl text-slate-400 hover:bg-[#1B2129] hover:text-slate-100"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-5">
            <div>
              <label htmlFor="conn-name-input" className="block text-xs font-medium text-slate-400">
                Connector Name
              </label>
              <input
                id="conn-name-input"
                type="text"
                required
                autoFocus
                value={connName}
                onChange={(e) => setConnName(e.target.value)}
                placeholder="e.g. Notion MCP Server, Home Assistant, n8n Webhook"
                className="mt-1 min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-3 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="conn-cat-select" className="block text-xs font-medium text-slate-400">
                  Category
                </label>
                <select
                  id="conn-cat-select"
                  value={connCategory}
                  onChange={(e) => setConnCategory(e.target.value as ConnectorCategory)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-2.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                >
                  <option value="mcp">MCP Server</option>
                  <option value="webhook">Webhook / Automation</option>
                  <option value="cloud-ai">Cloud AI</option>
                  <option value="productivity">Productivity</option>
                  <option value="device">Device / Local</option>
                  <option value="custom">Custom</option>
                </select>
              </div>
              <div>
                <label htmlFor="conn-scope-select" className="block text-xs font-medium text-slate-400">
                  Available To
                </label>
                <select
                  id="conn-scope-select"
                  value={connScope}
                  onChange={(e) => setConnScope(e.target.value as AgentTarget)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-2.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                >
                  <option value="both">Phone + Cloud Agents</option>
                  <option value="cloud">Cloud Agent Only</option>
                  <option value="phone">Phone Agent Only</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="conn-url-input" className="block text-xs font-medium text-slate-400">
                Endpoint URL (HTTPS or local loopback)
              </label>
              <input
                id="conn-url-input"
                type="url"
                value={connEndpoint}
                onChange={(e) => setConnEndpoint(e.target.value)}
                placeholder="https://mcp.example.com/mcp or https://hooks.zapier.com/..."
                className="mt-1 min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-3 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="conn-auth-select" className="block text-xs font-medium text-slate-400">
                  Auth Type
                </label>
                <select
                  id="conn-auth-select"
                  value={connAuthType}
                  onChange={(e) => setConnAuthType(e.target.value as ConnectorAuthType)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-2.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                >
                  <option value="none">None</option>
                  <option value="bearer">Bearer Token</option>
                  <option value="api-key">API Key Header</option>
                  <option value="oauth-bridge">OAuth / Bridge</option>
                  <option value="local-loopback">Local Loopback</option>
                </select>
              </div>
              <div>
                <label htmlFor="conn-secret-input" className="block text-xs font-medium text-slate-400">
                  Token / Secret (Device-Only)
                </label>
                <input
                  id="conn-secret-input"
                  type="password"
                  autoComplete="off"
                  value={connSecretInput}
                  onChange={(e) => setConnSecretInput(e.target.value)}
                  placeholder={
                    editingConnId && getConnectorSecret(editingConnId)
                      ? 'Saved on device (leave blank to keep)'
                      : 'Optional bearer / API token'
                  }
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-3 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="conn-desc-input" className="block text-xs font-medium text-slate-400">
                Description
              </label>
              <input
                id="conn-desc-input"
                type="text"
                value={connDescription}
                onChange={(e) => setConnDescription(e.target.value)}
                placeholder="What can your agents do with this connector?"
                className="mt-1 min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-3 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="conn-caps-input" className="block text-xs font-medium text-slate-400">
                Capabilities (comma-separated)
              </label>
              <input
                id="conn-caps-input"
                type="text"
                value={connCapabilities}
                onChange={(e) => setConnCapabilities(e.target.value)}
                placeholder="Read calendar, Create task, Send webhook"
                className="mt-1 min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-3 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/8 px-3 py-2 text-[11px] text-emerald-200">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>Tokens stay in your browser’s device-local vault and are stripped from portable backups.</span>
            </div>
          </div>

          <div className="flex items-center gap-2 border-t border-[#242C37] p-4">
            <button
              type="button"
              onClick={closeConnectorDialog}
              className="min-h-[44px] flex-1 rounded-xl border border-[#242C37] bg-[#1B2129] text-sm font-semibold text-slate-300 hover:border-slate-500"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[44px] flex-[2] rounded-xl bg-sky-500 text-sm font-semibold text-slate-950 hover:bg-sky-400"
            >
              {editingConnId ? 'Save Changes' : 'Add Connector'}
            </button>
          </div>
        </form>
      </dialog>

      {/* ================= NATIVE <dialog>: CREATE / EDIT SKILL ================= */}
      <dialog
        ref={skillDialogRef}
        aria-labelledby="skill-dialog-title"
        {...({ closedby: 'any' } as Record<string, string>)}
        className="m-auto w-[calc(100%-1.5rem)] max-w-lg rounded-2xl border border-[#242C37] bg-[#14181E] p-0 text-slate-100 shadow-2xl"
      >
        <form onSubmit={handleSaveSkill} className="flex max-h-[88dvh] flex-col">
          <div className="flex items-center justify-between border-b border-[#242C37] px-5 py-4">
            <h1 id="skill-dialog-title" className="text-base font-semibold text-slate-100">
              {editingSkillId ? 'Edit Agent Skill' : 'Create Agent Skill'}
            </h1>
            <button
              type="button"
              onClick={closeSkillDialog}
              aria-label="Close skill dialog"
              className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl text-slate-400 hover:bg-[#1B2129] hover:text-slate-100"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-5">
            <div>
              <label htmlFor="skill-name-input" className="block text-xs font-medium text-slate-400">
                Skill Name
              </label>
              <input
                id="skill-name-input"
                type="text"
                required
                autoFocus
                value={skillName}
                onChange={(e) => setSkillName(e.target.value)}
                placeholder="e.g. Morning Briefing, Stage Crowd Work Coach"
                className="mt-1 min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-3 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="skill-cat-select" className="block text-xs font-medium text-slate-400">
                  Category
                </label>
                <select
                  id="skill-cat-select"
                  value={skillCategory}
                  onChange={(e) => setSkillCategory(e.target.value as SkillCategory)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-2.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                >
                  <option value="voice">Voice</option>
                  <option value="productivity">Productivity</option>
                  <option value="doordash">DoorDash</option>
                  <option value="comedy">Comedy</option>
                  <option value="research">Research</option>
                  <option value="automation">Automation</option>
                  <option value="custom">Custom</option>
                </select>
              </div>
              <div>
                <label htmlFor="skill-target-select" className="block text-xs font-medium text-slate-400">
                  Applies To Agent
                </label>
                <select
                  id="skill-target-select"
                  value={skillTarget}
                  onChange={(e) => setSkillTarget(e.target.value as AgentTarget)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-2.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                >
                  <option value="both">Phone + Cloud Agents</option>
                  <option value="phone">Phone Agent Only</option>
                  <option value="cloud">Cloud Agent Only</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="skill-desc-input" className="block text-xs font-medium text-slate-400">
                Short Description
              </label>
              <input
                id="skill-desc-input"
                type="text"
                value={skillDescription}
                onChange={(e) => setSkillDescription(e.target.value)}
                placeholder="When should the agent use this skill?"
                className="mt-1 min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-3 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="skill-triggers-input" className="block text-xs font-medium text-slate-400">
                Voice Trigger Phrases (comma-separated)
              </label>
              <input
                id="skill-triggers-input"
                type="text"
                value={skillTriggers}
                onChange={(e) => setSkillTriggers(e.target.value)}
                placeholder="morning brief, plan my shift, quick recap"
                className="mt-1 min-h-[42px] w-full rounded-xl border border-[#242C37] bg-[#0B0D10] px-3 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="skill-instructions-input"
                className="block text-xs font-medium text-slate-400"
              >
                Skill Instructions (injected into Phone &amp; Cloud agent system prompt)
              </label>
              <textarea
                id="skill-instructions-input"
                required
                rows={5}
                value={skillInstructions}
                onChange={(e) => setSkillInstructions(e.target.value)}
                placeholder="Write clear, step-by-step instructions or paste a SKILL.md body..."
                className="mt-1 w-full rounded-xl border border-[#242C37] bg-[#0B0D10] p-3 text-xs leading-relaxed text-slate-100 focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 border-t border-[#242C37] p-4">
            <button
              type="button"
              onClick={closeSkillDialog}
              className="min-h-[44px] flex-1 rounded-xl border border-[#242C37] bg-[#1B2129] text-sm font-semibold text-slate-300 hover:border-slate-500"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[44px] flex-[2] rounded-xl bg-sky-500 text-sm font-semibold text-slate-950 hover:bg-sky-400"
            >
              {editingSkillId ? 'Save Skill' : 'Create Skill'}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
};
