import {
  AgentCommandResult,
  AgentSkill,
  AgentSuggestedAction,
  CaptureItem,
  CloudAgentSettings,
  ConnectorItem,
  DoorDashSettings,
  VoiceChatMessage,
} from '../types';
import { cleanTranscriptDeterministic } from './gemmaRuntime';
import { getConnectorSecret, getLocalCloudApiKey } from './secrets';

export interface CloudAgentServerStatus {
  configured: boolean;
  defaultModel: string;
  availableModels: string[];
  reachable: boolean;
}

export async function fetchCloudAgentStatus(): Promise<CloudAgentServerStatus> {
  try {
    const res = await fetch('/api/cloud-agent/status');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as {
      configured?: boolean;
      defaultModel?: string;
      availableModels?: string[];
    };
    return {
      configured: Boolean(data.configured),
      defaultModel: data.defaultModel || 'gemini-helium',
      availableModels:
        Array.isArray(data.availableModels) && data.availableModels.length > 0
          ? data.availableModels
          : ['gemini-helium', 'gemini-4-neon', 'gemini-4-carbon', 'gemini-3.5-flash-lite'],
      reachable: true,
    };
  } catch {
    return {
      configured: false,
      defaultModel: 'gemini-helium',
      availableModels: ['gemini-helium', 'gemini-4-neon', 'gemini-4-carbon', 'gemini-3.5-flash-lite'],
      reachable: false,
    };
  }
}

export function cleanForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' code snippet omitted ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-•*]\s+/gm, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function askCloudAgent(
  query: string,
  context: {
    captures: CaptureItem[];
    doordashSettings: DoorDashSettings;
    cloudSettings: CloudAgentSettings;
    skills: AgentSkill[];
    connectors: ConnectorItem[];
    history?: VoiceChatMessage[];
    previousInteractionId?: string;
    voiceMode?: boolean;
  }
): Promise<AgentCommandResult> {
  const started = performance.now();
  const trimmed = query.trim();

  const activeCaptures = context.captures.filter((c) => !c.deletedAt);
  const nowCards = activeCaptures
    .filter((c) => c.pinnedNow && c.status !== 'done')
    .slice(0, 3)
    .map((c) => ({ id: c.id, title: c.title, category: c.category, status: c.status }));

  const activeCloudSkills = context.cloudSettings.includeActiveSkills
    ? context.skills.filter(
        (s) => s.enabled && (s.targetAgent === 'cloud' || s.targetAgent === 'both')
      )
    : [];

  const connectedCloudConnectors = context.connectors.filter(
    (c) =>
      c.enabled &&
      c.status === 'connected' &&
      (c.agentScope === 'cloud' || c.agentScope === 'both')
  );

  const clientApiKey = getLocalCloudApiKey();

  const res = await fetch('/api/cloud-agent/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: trimmed,
      provider: context.cloudSettings.provider,
      model: context.cloudSettings.model,
      customEndpointUrl: context.cloudSettings.customEndpointUrl,
      clientApiKey: clientApiKey || undefined,
      previousInteractionId: context.previousInteractionId,
      history: (context.history ?? [])
        .filter((m) => m.agentTarget === 'cloud' && !m.error)
        .slice(-10)
        .map((m) => ({ role: m.role, text: m.text })),
      systemContext: {
        voiceMode: Boolean(context.voiceMode),
        nowCards: context.cloudSettings.includeNowContext ? nowCards : [],
        counts: {
          open: activeCaptures.filter((c) => c.status === 'open').length,
          waiting: activeCaptures.filter((c) => c.status === 'waiting').length,
          done: activeCaptures.filter((c) => c.status === 'done').length,
        },
        doordashRules: context.doordashSettings,
        activeSkills: activeCloudSkills.map((s) => ({
          name: s.name,
          description: s.description,
          instructions: s.instructions,
        })),
        connectedConnectors: connectedCloudConnectors.map((c) => ({
          name: c.name,
          category: c.category,
          capabilities: c.capabilities,
        })),
      },
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    reply?: string;
    provider?: 'gemini-cloud' | 'cloud-custom';
    providerLabel?: string;
    interactionId?: string;
    latencyMs?: number;
    error?: string;
    code?: string;
  };

  if (!res.ok) {
    const err = new Error(data.error || `Cloud Agent request failed (HTTP ${res.status}).`);
    (err as Error & { code?: string }).code = data.code;
    throw err;
  }

  const reply = (data.reply ?? '').trim();
  const suggestedActions: AgentSuggestedAction[] = [];

  // Helpful follow-up actions derived from query + reply
  const cleaned = cleanTranscriptDeterministic(reply || trimmed);
  suggestedActions.push({
    type: 'create_capture',
    label: `Save Cloud reply as #${cleaned.suggestedTag}`,
    payload: {
      title: cleaned.title,
      rawText: `Q: ${trimmed}\n\nCloud Agent:\n${reply}`,
      cleanedBullets: cleaned.cleanedBullets,
      category: cleaned.suggestedTag,
      pinnedNow: false,
    },
  });

  // Offer dispatching to any enabled webhook connector
  const webhookConn = context.connectors.find(
    (c) => c.enabled && c.category === 'webhook' && Boolean(c.endpointUrl?.trim())
  );
  if (webhookConn) {
    suggestedActions.push({
      type: 'trigger_connector',
      label: `Send to ${webhookConn.name}`,
      payload: {
        connectorId: webhookConn.id,
        text: `Prompt: ${trimmed}\nReply: ${reply}`,
      },
    });
  }

  return {
    reply,
    provider: data.provider ?? 'gemini-cloud',
    providerLabel: data.providerLabel ?? `Cloud · ${context.cloudSettings.model}`,
    suggestedActions,
    gemmaTurnPrompt: '',
    latencyMs: data.latencyMs ?? Math.round(performance.now() - started),
    skillsApplied: activeCloudSkills.map((s) => s.name),
    connectorsUsed: connectedCloudConnectors.map((c) => c.name),
    interactionId: data.interactionId,
  };
}

export async function testConnectorConnection(connector: ConnectorItem): Promise<{
  ok: boolean;
  message: string;
  latencyMs?: number;
}> {
  if (connector.id === 'conn-gemini-cloud') {
    const status = await fetchCloudAgentStatus();
    const localKey = getLocalCloudApiKey();
    if (status.configured || localKey) {
      return {
        ok: true,
        message: status.configured
          ? `Connected via server GEMINI_API_KEY (default: ${status.defaultModel}).`
          : 'Connected via device-local Gemini API key.',
      };
    }
    return {
      ok: false,
      message: 'No GEMINI_API_KEY found on server or device. Add a key in Cloud Agent settings above.',
    };
  }

  if (connector.category === 'device' || connector.id === 'conn-j-command-os') {
    return {
      ok: true,
      message: `${connector.name} is active locally on this device.`,
    };
  }

  if (!connector.endpointUrl?.trim()) {
    return {
      ok: false,
      message: 'Add an endpoint URL first, then tap Test.',
    };
  }

  const secret = getConnectorSecret(connector.id);
  const res = await fetch('/api/connectors/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      endpointUrl: connector.endpointUrl.trim(),
      category: connector.category,
      authType: connector.authType,
      secret: secret || undefined,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    message?: string;
    latencyMs?: number;
  };
  return {
    ok: Boolean(data.ok),
    message: data.message || (data.ok ? 'Connected.' : 'Connection test failed.'),
    latencyMs: data.latencyMs,
  };
}

export async function dispatchToConnector(
  connector: ConnectorItem,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; message: string }> {
  if (!connector.endpointUrl?.trim()) {
    return { ok: false, message: `${connector.name} has no endpoint URL configured.` };
  }
  const secret = getConnectorSecret(connector.id);
  const res = await fetch('/api/connectors/dispatch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      endpointUrl: connector.endpointUrl.trim(),
      authType: connector.authType,
      secret: secret || undefined,
      payload,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
  return {
    ok: Boolean(data.ok),
    message: data.message || (data.ok ? `Sent to ${connector.name}.` : 'Dispatch failed.'),
  };
}
