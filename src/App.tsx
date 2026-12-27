import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  AlertCircle,
  AudioLines,
  Cpu,
  LayoutGrid,
  NotebookPen,
  Plug,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import {
  ALL_CATEGORIES,
  AgentSkill,
  AgentSuggestedAction,
  AgentTarget,
  CaptureItem,
  CategoryTag,
  CloudAgentSettings,
  ConnectorItem,
  ConnectSubTab,
  DoorDashSettings,
  GemmaRuntimeSettings,
  ItemStatus,
  JokeCard,
  PersistedAppState,
  PortableBackendsConfig,
  TabId,
  ToolSubTab,
  VoiceChatMessage,
} from './types';
import {
  buildFullBackupSnapshot,
  loadStateAsync,
  loadStateSync,
  mergeImportedSnapshot,
  saveState,
} from './lib/storage';
import {
  askGemmaAgent,
  cleanTranscriptDeterministic,
  GemmaRuntimeStatus,
} from './lib/gemmaRuntime';
import {
  askCloudAgent,
  CloudAgentServerStatus,
  dispatchToConnector,
  fetchCloudAgentStatus,
} from './lib/cloudAgent';
import { getLocalCloudApiKey } from './lib/secrets';
import { liteRtlmRepository } from './lib/LiteRtlmRepository';
import { downloadTextFile } from './lib/format';
import { useOnlineStatus } from './hooks/usePWA';
import { HubView } from './components/HubView';
import { TalkView } from './components/TalkView';
import { CaptureView } from './components/CaptureView';
import { ConnectView } from './components/ConnectView';
import { AgentToolsView } from './components/AgentToolsView';
import { HistoryView } from './components/HistoryView';
import { BackendConfigDrawer } from './components/BackendConfigDrawer';
import { GemmaEngineDrawer } from './components/GemmaEngineDrawer';
import { PWAInstallButton } from './components/PWAInstallButton';
import { AccountSyncButton } from './components/AccountSyncButton';
import { auth } from './lib/firebase';
import {
  deleteRemoteCapture,
  emptyRemoteTrash,
  fetchRemoteWorkspace,
  mergeCapturesByRecency,
  syncWorkspaceWithAccount,
} from './lib/cloudSync';

type PrimaryNavTab = 'hub' | 'talk' | 'capture' | 'connect' | 'tools';

const NAV_TABS: Array<{
  id: PrimaryNavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'hub', label: 'Hub', icon: LayoutGrid },
  { id: 'talk', label: 'Talk', icon: AudioLines },
  { id: 'capture', label: 'Capture', icon: NotebookPen },
  { id: 'connect', label: 'Connect', icon: Plug },
  { id: 'tools', label: 'Tools', icon: Wrench },
];

export default function App() {
  const [state, setState] = useState<PersistedAppState>(() => loadStateSync());
  const [activeTab, setActiveTab] = useState<TabId>('hub');
  const [activeTool, setActiveTool] = useState<ToolSubTab>('doordash');
  const [activeConnectTab, setActiveConnectTab] = useState<ConnectSubTab>('connectors');
  const [captureTag, setCaptureTag] = useState<CategoryTag | undefined>(undefined);
  const [autoVoice, setAutoVoice] = useState(false);
  const [autoAi, setAutoAi] = useState(false);
  const [talkAutoVoice, setTalkAutoVoice] = useState(false);
  const [talkLaunchTarget, setTalkLaunchTarget] = useState<AgentTarget | undefined>(undefined);
  const [talkPrefillPrompt, setTalkPrefillPrompt] = useState<string | null>(null);
  const [homeModeBanner, setHomeModeBanner] = useState(false);
  const [doordashPrefill, setDoordashPrefill] = useState<{
    payout: number;
    miles: number;
    minutes: number;
  } | null>(null);

  const [backendDrawerOpen, setBackendDrawerOpen] = useState(false);
  const [gemmaDrawerOpen, setGemmaDrawerOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [isSyncingAccount, setIsSyncingAccount] = useState(false);
  const [syncErrorBanner, setSyncErrorBanner] = useState<string | null>(null);

  const [gemmaStatus, setGemmaStatus] = useState<GemmaRuntimeStatus>(() =>
    liteRtlmRepository.getStatus()
  );
  const [cloudServerStatus, setCloudServerStatus] = useState<CloudAgentServerStatus>({
    configured: false,
    defaultModel: 'gemini-helium',
    availableModels: ['gemini-helium', 'gemini-4-neon', 'gemini-4-carbon', 'gemini-3.5-flash-lite'],
    reachable: false,
  });

  const isOnline = useOnlineStatus();
  const toastTimerRef = useRef<number | null>(null);
  const hydratedRef = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;
  const skipNextAutoSyncRef = useRef(false);
  const autoSyncTimerRef = useRef<number | null>(null);
  const syncedUidRef = useRef<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const performFullAccountMergeSync = useCallback(
    async (announceSuccess = false) => {
      if (!auth.currentUser || !navigator.onLine) return;
      setIsSyncingAccount(true);
      try {
        const baseLocal = hydratedRef.current ? stateRef.current : await loadStateAsync();
        const remote = await fetchRemoteWorkspace();
        const mergedCaptures = mergeCapturesByRecency(baseLocal.captures, remote.captures);
        const mergedState: PersistedAppState = {
          ...baseLocal,
          captures: mergedCaptures,
          backendsConfig: remote.backendsConfig ?? baseLocal.backendsConfig,
          doordashSettings: remote.doordashSettings ?? baseLocal.doordashSettings,
          jokeCards:
            remote.jokeCards && remote.jokeCards.length > 0
              ? remote.jokeCards
              : baseLocal.jokeCards,
        };

        await syncWorkspaceWithAccount(mergedState);
        skipNextAutoSyncRef.current = true;
        setState(mergedState);
        setSyncErrorBanner(null);
        if (announceSuccess) {
          notify('Synced captures and settings with your account.');
        }
      } catch {
        setSyncErrorBanner(
          'Account sync is temporarily unavailable. Your changes are safely stored offline on this device.'
        );
      } finally {
        setIsSyncingAccount(false);
      }
    },
    [notify]
  );

  // Listen for Firebase Auth user state changes
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setAuthUser(firebaseUser);
      if (firebaseUser) {
        if (syncedUidRef.current !== firebaseUser.uid) {
          syncedUidRef.current = firebaseUser.uid;
          void performFullAccountMergeSync(false);
        }
      } else {
        syncedUidRef.current = null;
        setSyncErrorBanner(null);
      }
    });
    return () => unsubscribe();
  }, [performFullAccountMergeSync]);

  // Hydrate authoritative IndexedDB state on mount
  useEffect(() => {
    let active = true;
    void loadStateAsync().then((loaded) => {
      if (active) {
        skipNextAutoSyncRef.current = true;
        setState(loaded);
        hydratedRef.current = true;
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Persist every state change to IndexedDB + localStorage mirror, and debounce account sync when signed in
  useEffect(() => {
    if (!hydratedRef.current) {
      hydratedRef.current = true;
    }
    void saveState(state);

    if (skipNextAutoSyncRef.current) {
      skipNextAutoSyncRef.current = false;
      return;
    }

    if (!authUser || !isOnline) return;

    if (autoSyncTimerRef.current) {
      window.clearTimeout(autoSyncTimerRef.current);
    }
    autoSyncTimerRef.current = window.setTimeout(() => {
      if (!auth.currentUser || !navigator.onLine) return;
      setIsSyncingAccount(true);
      void syncWorkspaceWithAccount(stateRef.current)
        .then(() => {
          setSyncErrorBanner(null);
        })
        .catch(() => {
          setSyncErrorBanner(
            'Account sync is temporarily unavailable. Your changes are safely stored offline on this device.'
          );
        })
        .finally(() => {
          setIsSyncingAccount(false);
        });
    }, 1200);

    return () => {
      if (autoSyncTimerRef.current) {
        window.clearTimeout(autoSyncTimerRef.current);
      }
    };
  }, [state, authUser, isOnline]);

  useEffect(() => {
    return liteRtlmRepository.subscribe((nextStatus) => {
      setGemmaStatus(nextStatus);
    });
  }, []);

  const refreshGemmaStatus = useCallback(async () => {
    await liteRtlmRepository.refreshStatus(state.gemmaSettings);
  }, [state.gemmaSettings]);

  useEffect(() => {
    void refreshGemmaStatus();
  }, [refreshGemmaStatus]);

  const refreshCloudStatus = useCallback(async () => {
    const status = await fetchCloudAgentStatus();
    setCloudServerStatus(status);
    const hasLocalKey = Boolean(getLocalCloudApiKey());
    setState((prev) => {
      const targetStatus = status.configured || hasLocalKey ? 'connected' : 'disconnected';
      const existing = prev.connectors.find((c) => c.id === 'conn-gemini-cloud');
      if (!existing || existing.status === targetStatus) return prev;
      return {
        ...prev,
        connectors: prev.connectors.map((c) =>
          c.id === 'conn-gemini-cloud'
            ? {
                ...c,
                status: targetStatus,
                lastTestNote: status.configured
                  ? `Server GEMINI_API_KEY ready (${status.defaultModel})`
                  : hasLocalKey
                    ? 'Device-local API key ready'
                    : 'Configure server GEMINI_API_KEY or add local key',
              }
            : c
        ),
      };
    });
  }, []);

  useEffect(() => {
    if (isOnline) {
      void refreshCloudStatus();
    }
  }, [isOnline, refreshCloudStatus]);

  // Apply URL Query Deep Links (MacroDroid triggers & note ingestion)
  const applyQueryRoute = useCallback(
    (search: string, replaceUrl = false) => {
      const params = new URLSearchParams(search);
      if (Array.from(params.keys()).length === 0) return;

      const tabParam = params.get('tab')?.toLowerCase();
      if (tabParam === 'triggers') {
        setActiveTab('connect');
        setActiveConnectTab('triggers');
      } else if (tabParam === 'handoff') {
        setActiveTab('connect');
        setActiveConnectTab('handoff');
      } else if (
        tabParam &&
        (['hub', 'talk', 'capture', 'connect', 'tools', 'history'] as TabId[]).includes(
          tabParam as TabId
        )
      ) {
        setActiveTab(tabParam as TabId);
      }

      const subParam = params.get('sub')?.toLowerCase();
      if (
        subParam === 'connectors' ||
        subParam === 'skills' ||
        subParam === 'triggers' ||
        subParam === 'handoff'
      ) {
        setActiveConnectTab(subParam);
        if (!tabParam) setActiveTab('connect');
      }

      const agentParam = params.get('agent')?.toLowerCase();
      if (agentParam === 'phone' || agentParam === 'cloud' || agentParam === 'both') {
        setTalkLaunchTarget(agentParam);
      }

      const toolParam = params.get('tool')?.toLowerCase();
      if (toolParam === 'doordash' || toolParam === 'timer' || toolParam === 'decision') {
        setActiveTool(toolParam);
        if (!tabParam) setActiveTab('tools');
      }

      const tagParam = params.get('tag');
      let parsedTag: CategoryTag | undefined;
      if (tagParam) {
        const found = ALL_CATEGORIES.find(
          (c) => c.toLowerCase() === tagParam.replace(/^#/, '').toLowerCase()
        );
        if (found) {
          parsedTag = found;
          setCaptureTag(found);
        }
      }

      if (params.get('voice') === '1') {
        if (tabParam === 'talk') {
          setTalkAutoVoice(true);
        } else {
          setAutoVoice(true);
        }
      }
      if (params.get('ai') === '1') setAutoAi(true);
      if (params.get('mode') === 'home') {
        setHomeModeBanner(true);
        if (!tabParam) setActiveTab('hub');
      }

      const ingestNote = params.get('ingest_note');
      if (ingestNote && ingestNote.trim()) {
        const cleaned = cleanTranscriptDeterministic(ingestNote.trim());
        const nowIso = new Date().toISOString();
        const cat = parsedTag ?? cleaned.suggestedTag;
        const pin = params.get('pin') === '1' || cat === 'Now';
        const newItem: CaptureItem = {
          id: `macro-${Date.now()}`,
          title: cleaned.title,
          rawText: ingestNote.trim(),
          cleanedBullets: cleaned.cleanedBullets,
          category: cat,
          status: 'open',
          pinnedNow: pin,
          aiModeUsed: 'local-rules',
          createdAt: nowIso,
          updatedAt: nowIso,
          deletedAt: null,
        };
        setState((prev) => ({
          ...prev,
          captures: [newItem, ...prev.captures],
        }));
        notify(`MacroDroid ingested #${cat}: "${cleaned.title}"`);
      }

      if (replaceUrl && typeof window !== 'undefined' && window.history.replaceState) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    },
    [notify]
  );

  // Run query router once on launch
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search) {
      applyQueryRoute(window.location.search, true);
    }
  }, [applyQueryRoute]);

  // ---------------- Core State Mutations ----------------
  const handleSaveCapture = useCallback(
    (payload: Omit<CaptureItem, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>) => {
      const nowIso = new Date().toISOString();
      const created: CaptureItem = {
        ...payload,
        id: `cap-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        createdAt: nowIso,
        updatedAt: nowIso,
        deletedAt: null,
      };
      setState((prev) => ({
        ...prev,
        captures: [created, ...prev.captures],
      }));
      notify(
        payload.pinnedNow
          ? `Saved & pinned to NOW: "${created.title}"`
          : `Saved locally (#${created.category}).`
      );
    },
    [notify]
  );

  const handleUpdateStatus = useCallback((id: string, status: ItemStatus) => {
    const nowIso = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      captures: prev.captures.map((c) =>
        c.id === id ? { ...c, status, updatedAt: nowIso } : c
      ),
    }));
  }, []);

  const handleTogglePin = useCallback((id: string) => {
    const nowIso = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      captures: prev.captures.map((c) =>
        c.id === id ? { ...c, pinnedNow: !c.pinnedNow, updatedAt: nowIso } : c
      ),
    }));
  }, []);

  const handleSoftDelete = useCallback(
    (id: string) => {
      const nowIso = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        captures: prev.captures.map((c) =>
          c.id === id ? { ...c, deletedAt: nowIso, updatedAt: nowIso, pinnedNow: false } : c
        ),
      }));
      notify('Moved capture to Recoverable Trash.');
    },
    [notify]
  );

  const handleRestore = useCallback(
    (id: string) => {
      const nowIso = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        captures: prev.captures.map((c) =>
          c.id === id ? { ...c, deletedAt: null, updatedAt: nowIso } : c
        ),
      }));
      notify('Restored capture from Trash.');
    },
    [notify]
  );

  const handleDeleteForever = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        captures: prev.captures.filter((c) => c.id !== id),
      }));
      if (auth.currentUser && navigator.onLine) {
        void deleteRemoteCapture(id).catch(() => {
          setSyncErrorBanner(
            'Unable to remove item from your synced account right now. Please try Sync Now later.'
          );
        });
      }
      notify('Permanently deleted item.');
    },
    [notify]
  );

  const handleEmptyTrash = useCallback(() => {
    const trashedIds = stateRef.current.captures
      .filter((c) => Boolean(c.deletedAt))
      .map((c) => c.id);
    setState((prev) => ({
      ...prev,
      captures: prev.captures.filter((c) => !c.deletedAt),
    }));
    if (auth.currentUser && navigator.onLine && trashedIds.length > 0) {
      void emptyRemoteTrash(trashedIds).catch(() => {
        setSyncErrorBanner(
          'Unable to empty synced account trash right now. Please try Sync Now later.'
        );
      });
    }
    notify('Emptied Trash.');
  }, [notify]);

  const handleExportBackup = useCallback(() => {
    const json = buildFullBackupSnapshot(state);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`j-phone-agent-backup-${stamp}.json`, json, 'application/json');
    setState((prev) => ({ ...prev, lastBackupAt: new Date().toISOString() }));
    notify('Exported offline JSON backup snapshot.');
  }, [state, notify]);

  const handleImportSnapshotText = useCallback(
    (raw: string) => {
      try {
        const { nextState, importedCount, updatedBackends } = mergeImportedSnapshot(state, raw);
        setState(nextState);
        notify(
          `Imported ${importedCount} item${importedCount === 1 ? '' : 's'}${
            updatedBackends ? ' + backends.json' : ''
          }.`
        );
      } catch (err) {
        notify(`Import failed: ${err instanceof Error ? err.message : 'Invalid JSON'}`);
      }
    },
    [state, notify]
  );

  const handleUpdateBackends = useCallback((next: PortableBackendsConfig) => {
    setState((prev) => ({ ...prev, backendsConfig: next }));
  }, []);

  const handleUpdateDoordash = useCallback((next: DoorDashSettings) => {
    setState((prev) => ({ ...prev, doordashSettings: next }));
  }, []);

  const handleUpdateJokes = useCallback((next: JokeCard[]) => {
    setState((prev) => ({ ...prev, jokeCards: next }));
  }, []);

  const handleUpdateGemmaSettings = useCallback((next: GemmaRuntimeSettings) => {
    setState((prev) => ({ ...prev, gemmaSettings: next }));
  }, []);

  const handleUpdateCloudSettings = useCallback((next: CloudAgentSettings) => {
    setState((prev) => ({ ...prev, cloudSettings: next }));
  }, []);

  const handleUpdateConnectors = useCallback((next: ConnectorItem[]) => {
    setState((prev) => ({ ...prev, connectors: next }));
  }, []);

  const handleUpdateSkills = useCallback((next: AgentSkill[]) => {
    setState((prev) => ({ ...prev, skills: next }));
  }, []);

  const handleUpdateVoiceMessages = useCallback(
    (updater: (prev: VoiceChatMessage[]) => VoiceChatMessage[]) => {
      setState((prev) => ({
        ...prev,
        voiceHistory: updater(prev.voiceHistory).slice(-50),
      }));
    },
    []
  );

  const handleAskAgent = useCallback(
    async (query: string, voiceMode = false) => {
      return askGemmaAgent(query, {
        captures: state.captures,
        doordashSettings: state.doordashSettings,
        backendsConfig: state.backendsConfig,
        gemmaSettings: state.gemmaSettings,
        skills: state.skills,
        connectors: state.connectors,
        voiceMode,
      });
    },
    [
      state.captures,
      state.doordashSettings,
      state.backendsConfig,
      state.gemmaSettings,
      state.skills,
      state.connectors,
    ]
  );

  const handleAskCloudAgent = useCallback(
    async (query: string, voiceMode = true, previousInteractionId?: string) => {
      return askCloudAgent(query, {
        captures: state.captures,
        doordashSettings: state.doordashSettings,
        cloudSettings: state.cloudSettings,
        skills: state.skills,
        connectors: state.connectors,
        history: state.voiceHistory,
        previousInteractionId,
        voiceMode,
      });
    },
    [
      state.captures,
      state.doordashSettings,
      state.cloudSettings,
      state.skills,
      state.connectors,
      state.voiceHistory,
    ]
  );

  const handleSaveReplyToCapture = useCallback(
    (userPrompt: string, reply: VoiceChatMessage) => {
      const cleaned = cleanTranscriptDeterministic(reply.text || userPrompt);
      handleSaveCapture({
        title: cleaned.title,
        rawText: userPrompt ? `Prompt: ${userPrompt}\n\n${reply.providerLabel}:\n${reply.text}` : reply.text,
        cleanedBullets: cleaned.cleanedBullets,
        category: cleaned.suggestedTag,
        status: 'open',
        pinnedNow: false,
        aiModeUsed: reply.agentTarget === 'cloud' ? 'gemini-cloud' : gemmaStatus.activeProvider,
      });
    },
    [gemmaStatus.activeProvider, handleSaveCapture]
  );

  const handleTrySkillInTalk = useCallback((skill: AgentSkill) => {
    setState((prev) => ({
      ...prev,
      skills: prev.skills.map((s) => (s.id === skill.id ? { ...s, enabled: true } : s)),
    }));
    setTalkLaunchTarget(skill.targetAgent);
    setTalkPrefillPrompt(skill.triggers[0] || `Use the ${skill.name} skill`);
    setActiveTab('talk');
  }, []);

  const handleExecuteAgentAction = useCallback(
    (action: AgentSuggestedAction) => {
      switch (action.type) {
        case 'create_capture':
          handleSaveCapture({
            ...action.payload,
            status: 'open',
            aiModeUsed: gemmaStatus.activeProvider,
          });
          break;
        case 'pin_now': {
          const nowIso = new Date().toISOString();
          setState((prev) => ({
            ...prev,
            captures: prev.captures.map((c) =>
              c.id === action.payload.itemId
                ? { ...c, pinnedNow: action.payload.pinned, updatedAt: nowIso }
                : c
            ),
          }));
          notify(action.payload.pinned ? 'Pinned to HUB → NOW.' : 'Unpinned from NOW.');
          break;
        }
        case 'set_status':
          handleUpdateStatus(action.payload.itemId, action.payload.status);
          notify(`Marked item ${action.payload.status}.`);
          break;
        case 'open_doordash_calc':
          setDoordashPrefill(action.payload);
          setActiveTool('doordash');
          setActiveTab('tools');
          break;
        case 'navigate':
          if (action.payload.tool) setActiveTool(action.payload.tool);
          if (action.payload.tag) setCaptureTag(action.payload.tag);
          if (action.payload.connectTab) setActiveConnectTab(action.payload.connectTab);
          if (action.payload.tab === 'triggers') {
            setActiveConnectTab('triggers');
            setActiveTab('connect');
          } else if (action.payload.tab === 'handoff') {
            setActiveConnectTab('handoff');
            setActiveTab('connect');
          } else {
            setActiveTab(action.payload.tab);
          }
          break;
        case 'trigger_connector': {
          const conn = stateRef.current.connectors.find((c) => c.id === action.payload.connectorId);
          if (!conn) {
            notify('Connector not found.');
            break;
          }
          void dispatchToConnector(conn, { text: action.payload.text }).then((res) => {
            notify(res.message);
          });
          break;
        }
      }
    },
    [gemmaStatus.activeProvider, handleSaveCapture, handleUpdateStatus, notify]
  );

  const nowCards = useMemo(
    () =>
      state.captures
        .filter((c) => !c.deletedAt && c.pinnedNow && c.status !== 'done')
        .slice(0, 3),
    [state.captures]
  );

  const comedyCaptures = useMemo(
    () => state.captures.filter((c) => !c.deletedAt && c.category === 'Comedy'),
    [state.captures]
  );

  const activeSkillCount = useMemo(
    () => state.skills.filter((s) => s.enabled).length,
    [state.skills]
  );

  const connectedConnectorCount = useMemo(
    () => state.connectors.filter((c) => c.enabled && c.status === 'connected').length,
    [state.connectors]
  );

  const isEdgeActive =
    gemmaStatus.activeProvider === 'gemma-edge-gpu' ||
    gemmaStatus.activeProvider === 'gemma-loopback' ||
    gemmaStatus.activeProvider === 'chrome-ai';

  const isNavTabActive = (tabId: PrimaryNavTab): boolean => {
    if (tabId === 'hub') return activeTab === 'hub' || activeTab === 'history';
    if (tabId === 'connect')
      return activeTab === 'connect' || activeTab === 'triggers' || activeTab === 'handoff';
    return activeTab === tabId;
  };

  return (
    <div className="flex h-[100dvh] min-h-[100dvh] w-full flex-col overflow-hidden bg-[#0B0D10] text-slate-100">
      {/* Compact Top Bar (3-zone contract; Blackletter ONLY on "J Phone Agent") */}
      <header className="z-30 shrink-0 border-b border-[#242C37] bg-[#0B0D10]/95 backdrop-blur-md pt-safe">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3.5 sm:gap-4 sm:px-4">
          <button
            type="button"
            onClick={() => setActiveTab('hub')}
            className="font-blackletter text-[24px] sm:text-[26px] leading-none tracking-wide text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          >
            J Phone Agent
          </button>

          {/* Desktop 5-link Navigation */}
          <nav aria-label="Primary" className="hidden items-center gap-6 md:flex">
            {NAV_TABS.map((tab) => {
              const active = isNavTabActive(tab.id);
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[40px] border-b-2 px-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-sky-400 text-slate-100'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Single Primary Header Action Cluster */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <AccountSyncButton
              user={authUser}
              syncing={isSyncingAccount}
              onManualSync={() => performFullAccountMergeSync(true)}
              onNotify={notify}
            />
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => setGemmaDrawerOpen(true)}
              aria-label="Open On-Phone Gemma Edge Engine settings"
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                isEdgeActive
                  ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-300'
                  : 'border-[#242C37] bg-[#14181E] text-slate-200 hover:border-sky-500/50'
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              <span className="sm:hidden">{isEdgeActive ? 'Gemma' : 'AI'}</span>
              <span className="hidden sm:inline">{isEdgeActive ? 'Gemma AI' : 'Edge AI'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Scrollable Content Area */}
      <main className="flex-1 overflow-y-auto overscroll-y-contain">
        <div className="mx-auto max-w-6xl px-4 pb-6 pt-4 md:pb-10">
        {!isOnline && (
          <div className="mb-3 flex items-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-xs font-medium text-amber-200">
            <WifiOff className="h-4 w-4 shrink-0 text-amber-400" />
            <span>Offline Mode — Running 100% locally from IndexedDB &amp; service worker cache.</span>
          </div>
        )}

        {syncErrorBanner && (
          <div
            role="alert"
            className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-200"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>{syncErrorBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setSyncErrorBanner(null)}
              aria-label="Dismiss sync notice"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-rose-300 hover:bg-rose-500/20"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {activeTab === 'hub' && (
          <HubView
            captures={state.captures}
            backendsConfig={state.backendsConfig}
            gemmaStatus={gemmaStatus}
            lastBackupAt={state.lastBackupAt}
            homeModeBanner={homeModeBanner}
            activeSkillCount={activeSkillCount}
            connectedConnectorCount={connectedConnectorCount}
            onDismissHomeMode={() => setHomeModeBanner(false)}
            onUpdateStatus={handleUpdateStatus}
            onTogglePin={handleTogglePin}
            onOpenBackendDrawer={() => setBackendDrawerOpen(true)}
            onOpenGemmaDrawer={() => setGemmaDrawerOpen(true)}
            onOpenHistory={() => setActiveTab('history')}
            onOpenCapture={() => setActiveTab('capture')}
            onOpenTalk={(startVoice) => {
              if (startVoice) setTalkAutoVoice(true);
              setActiveTab('talk');
            }}
            onOpenConnect={(subTab) => {
              setActiveConnectTab(subTab);
              setActiveTab('connect');
            }}
            onExportBackup={handleExportBackup}
            onImportSnapshotText={handleImportSnapshotText}
            onAskAgent={handleAskAgent}
            onExecuteAgentAction={handleExecuteAgentAction}
            onNotify={notify}
          />
        )}

        {activeTab === 'talk' && (
          <TalkView
            messages={state.voiceHistory}
            onUpdateMessages={handleUpdateVoiceMessages}
            gemmaStatus={gemmaStatus}
            cloudSettings={state.cloudSettings}
            cloudServerStatus={cloudServerStatus}
            onUpdateCloudSettings={handleUpdateCloudSettings}
            skills={state.skills}
            connectors={state.connectors}
            isOnline={isOnline}
            autoStartVoice={talkAutoVoice}
            initialTarget={talkLaunchTarget}
            prefillPrompt={talkPrefillPrompt}
            onConsumeLaunchFlags={() => {
              setTalkAutoVoice(false);
              setTalkPrefillPrompt(null);
            }}
            onAskPhoneAgent={handleAskAgent}
            onAskCloudAgent={handleAskCloudAgent}
            onExecuteAgentAction={handleExecuteAgentAction}
            onSaveReplyToCapture={handleSaveReplyToCapture}
            onOpenConnect={(subTab) => {
              setActiveConnectTab(subTab);
              setActiveTab('connect');
            }}
            onOpenGemmaDrawer={() => setGemmaDrawerOpen(true)}
            onNotify={notify}
          />
        )}

        {activeTab === 'capture' && (
          <CaptureView
            initialTag={captureTag}
            autoStartVoice={autoVoice}
            autoRunAi={autoAi}
            gemmaSettings={state.gemmaSettings}
            gemmaStatus={gemmaStatus}
            onSaveCapture={handleSaveCapture}
            onAskAgent={handleAskAgent}
            onConsumeDeepLinkFlags={() => {
              setAutoVoice(false);
              setAutoAi(false);
            }}
            onNotify={notify}
          />
        )}

        {(activeTab === 'connect' || activeTab === 'triggers' || activeTab === 'handoff') && (
          <ConnectView
            activeSubTab={activeConnectTab}
            onSelectSubTab={setActiveConnectTab}
            connectors={state.connectors}
            onUpdateConnectors={handleUpdateConnectors}
            skills={state.skills}
            onUpdateSkills={handleUpdateSkills}
            cloudSettings={state.cloudSettings}
            onUpdateCloudSettings={handleUpdateCloudSettings}
            cloudServerStatus={cloudServerStatus}
            onRefreshCloudStatus={refreshCloudStatus}
            captures={state.captures}
            backendsConfig={state.backendsConfig}
            gemmaSettings={state.gemmaSettings}
            gemmaStatus={gemmaStatus}
            onTestRoute={(qs) => applyQueryRoute(qs, false)}
            onTrySkillInTalk={handleTrySkillInTalk}
            onOpenGemmaDrawer={() => setGemmaDrawerOpen(true)}
            onNotify={notify}
          />
        )}

        {activeTab === 'tools' && (
          <AgentToolsView
            activeTool={activeTool}
            onSelectTool={setActiveTool}
            doordashSettings={state.doordashSettings}
            onUpdateDoordashSettings={handleUpdateDoordash}
            doordashPrefill={doordashPrefill}
            onConsumeDoordashPrefill={() => setDoordashPrefill(null)}
            jokeCards={state.jokeCards}
            onUpdateJokeCards={handleUpdateJokes}
            nowCards={nowCards}
            comedyCaptures={comedyCaptures}
            gemmaSettings={state.gemmaSettings}
            onQuickSaveCapture={(item) =>
              handleSaveCapture({
                ...item,
                status: 'open',
                aiModeUsed: gemmaStatus.activeProvider,
              })
            }
            onNotify={notify}
          />
        )}

        {activeTab === 'history' && (
          <HistoryView
            captures={state.captures}
            onBackToHub={() => setActiveTab('hub')}
            onUpdateStatus={handleUpdateStatus}
            onTogglePin={handleTogglePin}
            onSoftDelete={handleSoftDelete}
            onRestore={handleRestore}
            onDeleteForever={handleDeleteForever}
            onEmptyTrash={handleEmptyTrash}
          />
        )}
        </div>
      </main>

      {/* Mobile 5-Tab Bottom Navigation Bar (Pinned inside 100dvh flex shell so never clipped by iframes or browser bars) */}
      <nav
        aria-label="Mobile bottom"
        className="z-30 shrink-0 border-t border-[#242C37] bg-[#0B0D10]/98 backdrop-blur-md pb-safe md:hidden"
      >
        <div className="grid h-16 grid-cols-5 items-center px-1">
          {NAV_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = isNavTabActive(tab.id);
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl transition-colors ${
                  active ? 'text-sky-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap">
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Slide-up Drawers */}
      <BackendConfigDrawer
        open={backendDrawerOpen}
        config={state.backendsConfig}
        onClose={() => setBackendDrawerOpen(false)}
        onSave={handleUpdateBackends}
        onNotify={notify}
      />

      <GemmaEngineDrawer
        open={gemmaDrawerOpen}
        settings={state.gemmaSettings}
        status={gemmaStatus}
        nowCards={nowCards}
        onClose={() => setGemmaDrawerOpen(false)}
        onUpdateSettings={handleUpdateGemmaSettings}
        onRefreshStatus={refreshGemmaStatus}
        onImportGalleryReply={(text, tag) => {
          const cleaned = cleanTranscriptDeterministic(text);
          handleSaveCapture({
            title: cleaned.title,
            rawText: text,
            cleanedBullets: cleaned.cleanedBullets,
            category: tag,
            status: 'open',
            pinnedNow: true,
            aiModeUsed: 'edge-gallery',
          });
        }}
        onNotify={notify}
      />

      {/* Non-blocking Toast Confirmation */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 rounded-xl border border-sky-500/40 bg-[#14181E]/95 px-4 py-3 text-center text-xs font-medium text-slate-100 shadow-2xl backdrop-blur-md md:bottom-6"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
