import * as dotenv from 'dotenv';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  deleteCaptureForFirebaseUid,
  deleteTrashedCapturesForFirebaseUid,
  getOrCreateUser,
  getWorkspaceForFirebaseUid,
  upsertWorkspaceForUser,
  type WorkspacePayload,
} from './src/db/queries.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CLOUD_MODELS = [
  'gemini-helium',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-3.5-flash-lite',
] as const;

function getServerGeminiKey(): string {
  const key = (process.env['GEMINI_API_KEY'] ?? '').trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return '';
  return key;
}

function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    // Block cloud metadata hosts and link-local ranges
    if (
      host === 'metadata.google.internal' ||
      host === 'metadata' ||
      host.startsWith('169.254.') ||
      host.startsWith('fe80:')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

interface CloudChatRequestBody {
  message?: string;
  provider?: 'gemini-cloud' | 'openai-compatible';
  model?: string;
  customEndpointUrl?: string;
  clientApiKey?: string;
  previousInteractionId?: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  systemContext?: {
    voiceMode?: boolean;
    nowCards?: Array<{ id: string; title: string; category: string; status: string }>;
    counts?: { open: number; waiting: number; done: number };
    doordashRules?: { minDollarsPerMile: number; minNetHourly: number; gasCostPerMile: number };
    activeSkills?: Array<{ name: string; description: string; instructions: string }>;
    connectedConnectors?: Array<{ name: string; category: string; capabilities: string[] }>;
  };
}

function buildCloudSystemInstruction(ctx: CloudChatRequestBody['systemContext']): string {
  const lines: string[] = [
    'You are the Cloud Agent inside J Phone Agent (paired with an on-device Phone Gemma Agent on Samsung Galaxy S25 Ultra).',
    ctx?.voiceMode
      ? 'Voice conversation mode is ON: answer clearly in natural spoken English (2-4 concise sentences unless the user asks for depth). Avoid raw markdown asterisks or noisy bullet formatting.'
      : 'Be concise, tactical, and actionable.',
  ];

  if (ctx?.nowCards && ctx.nowCards.length > 0) {
    lines.push(
      `Active NOW cards (${ctx.nowCards.length}/3): ${ctx.nowCards
        .map((c) => `[${c.id}] ${c.title} (#${c.category}, ${c.status})`)
        .join(' | ')}`
    );
  }

  if (ctx?.counts) {
    lines.push(
      `Backlog status: ${ctx.counts.open} open, ${ctx.counts.waiting} waiting, ${ctx.counts.done} done.`
    );
  }

  if (ctx?.doordashRules) {
    lines.push(
      `DoorDash thresholds: >=$${ctx.doordashRules.minDollarsPerMile.toFixed(2)}/mi, >=$${ctx.doordashRules.minNetHourly.toFixed(0)}/hr net, gas $${ctx.doordashRules.gasCostPerMile.toFixed(2)}/mi.`
    );
  }

  if (ctx?.activeSkills && ctx.activeSkills.length > 0) {
    lines.push('Active User Skills (follow these instructions when relevant):');
    for (const s of ctx.activeSkills.slice(0, 8)) {
      lines.push(`- ${s.name}: ${s.instructions.slice(0, 360)}`);
    }
  }

  if (ctx?.connectedConnectors && ctx.connectedConnectors.length > 0) {
    lines.push(
      `Connected Connectors: ${ctx.connectedConnectors
        .map((c) => `${c.name} (${c.capabilities.slice(0, 3).join(', ')})`)
        .join('; ')}.`
    );
  }

  return lines.join('\n');
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env['PORT'] || 3000);

  app.use(express.json({ limit: '2mb' }));

  // ---------------- Cloud Agent & Connector Endpoints ----------------
  app.get('/api/cloud-agent/status', (_req, res) => {
    const serverConfigured = Boolean(getServerGeminiKey());
    res.json({
      configured: serverConfigured,
      defaultModel: CLOUD_MODELS[0],
      availableModels: [...CLOUD_MODELS],
    });
  });

  app.post('/api/cloud-agent/chat', async (req, res) => {
    const started = Date.now();
    const body = (req.body ?? {}) as CloudChatRequestBody;
    const message = String(body.message ?? '').trim();
    if (!message) {
      res.status(400).json({ error: 'Message is required.' });
      return;
    }

    const provider = body.provider === 'openai-compatible' ? 'openai-compatible' : 'gemini-cloud';
    const systemInstruction = buildCloudSystemInstruction(body.systemContext);

    if (provider === 'openai-compatible') {
      const endpoint = String(body.customEndpointUrl ?? '').trim();
      if (!endpoint || !isSafeExternalUrl(endpoint)) {
        res.status(400).json({
          code: 'INVALID_ENDPOINT',
          error: 'Enter a valid HTTPS (or local loopback) OpenAI-compatible chat completions URL in Connect → Connectors.',
        });
        return;
      }

      const targetUrl = endpoint.endsWith('/chat/completions')
        ? endpoint
        : `${endpoint.replace(/\/+$/, '')}/chat/completions`;
      const model = String(body.model ?? 'gpt-4o-mini').trim() || 'gpt-4o-mini';
      const apiKey = String(body.clientApiKey ?? '').trim();

      const priorMessages = Array.isArray(body.history)
        ? body.history.slice(-10).map((m) => ({
            role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
            content: String(m.text ?? ''),
          }))
        : [];

      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 30000);
        const upstream = await fetch(targetUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: systemInstruction },
              ...priorMessages,
              { role: 'user', content: message },
            ],
            temperature: 0.6,
          }),
          signal: controller.signal,
        });
        clearTimeout(timer);

        if (!upstream.ok) {
          const errText = await upstream.text().catch(() => '');
          res.status(upstream.status).json({
            error: `Custom Cloud Agent returned HTTP ${upstream.status}${errText ? `: ${errText.slice(0, 200)}` : ''}`,
          });
          return;
        }

        const data = (await upstream.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const reply = data.choices?.[0]?.message?.content?.trim() ?? '';
        if (!reply) {
          res.status(502).json({ error: 'Custom Cloud Agent returned an empty response.' });
          return;
        }

        res.json({
          reply,
          provider: 'cloud-custom',
          providerLabel: `Cloud Custom (${model})`,
          latencyMs: Date.now() - started,
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Failed to reach custom Cloud Agent endpoint.';
        res.status(502).json({ error: msg });
      }
      return;
    }

    // Default: Gemini Cloud via @google/genai Interactions API
    const apiKey = String(body.clientApiKey ?? '').trim() || getServerGeminiKey();
    if (!apiKey) {
      res.status(503).json({
        code: 'CLOUD_KEY_MISSING',
        error:
          'Cloud Agent API key is not configured yet. Open Connect → Connectors → Gemini Cloud Agent to add your Gemini API key (or set GEMINI_API_KEY on the server).',
      });
      return;
    }

    const requestedModel = String(body.model ?? CLOUD_MODELS[0]).trim();
    const model = (CLOUD_MODELS as readonly string[]).includes(requestedModel)
      ? requestedModel
      : CLOUD_MODELS[0];

    try {
      const ai = new GoogleGenAI({ apiKey });
      const interaction = await ai.interactions.create({
        model,
        input: message,
        system_instruction: systemInstruction,
        stream: false,
        ...(body.previousInteractionId
          ? { previous_interaction_id: String(body.previousInteractionId) }
          : {}),
      });
      const reply = (interaction.output_text ?? '').trim();
      if (!reply) {
        res.status(502).json({ error: 'Gemini Cloud Agent returned an empty reply.' });
        return;
      }

      res.json({
        reply,
        provider: 'gemini-cloud',
        providerLabel: `Cloud · ${model}`,
        interactionId: interaction.id,
        latencyMs: Date.now() - started,
      });
    } catch (err: unknown) {
      console.error('Gemini Cloud Agent error:', err);
      const msg = err instanceof Error ? err.message : 'Gemini Cloud Agent request failed.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/connectors/test', async (req, res) => {
    const started = Date.now();
    const url = String(req.body?.endpointUrl ?? '').trim();
    const category = String(req.body?.category ?? 'custom');
    const authType = String(req.body?.authType ?? 'none');
    const secret = String(req.body?.secret ?? '').trim();

    if (!url || !isSafeExternalUrl(url)) {
      res.status(400).json({ ok: false, message: 'Enter a valid http:// or https:// URL first.' });
      return;
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const headers: Record<string, string> = {};
      if (secret && authType === 'bearer') headers['Authorization'] = `Bearer ${secret}`;
      if (secret && authType === 'api-key') headers['x-api-key'] = secret;

      let response: Response;
      if (category === 'mcp') {
        headers['Content-Type'] = 'application/json';
        headers['Accept'] = 'application/json, text/event-stream';
        response = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'initialize',
            params: {
              protocolVersion: '2025-03-26',
              capabilities: {},
              clientInfo: { name: 'j-phone-agent', version: '1.0.0' },
            },
          }),
          signal: controller.signal,
        });
      } else {
        response = await fetch(url, {
          method: 'HEAD',
          headers,
          signal: controller.signal,
        });
        if (response.status === 405 || response.status === 501) {
          response = await fetch(url, { method: 'GET', headers, signal: controller.signal });
        }
      }
      clearTimeout(timer);

      const latencyMs = Date.now() - started;
      const reachable = response.status >= 200 && response.status < 500;
      res.json({
        ok: reachable,
        status: response.status,
        latencyMs,
        message: reachable
          ? `Endpoint reachable (HTTP ${response.status} · ${latencyMs}ms).`
          : `Endpoint returned HTTP ${response.status} (${latencyMs}ms).`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Connection failed.';
      res.json({
        ok: false,
        status: 0,
        latencyMs: Date.now() - started,
        message: `Could not reach endpoint: ${msg}`,
      });
    }
  });

  app.post('/api/connectors/dispatch', async (req, res) => {
    const url = String(req.body?.endpointUrl ?? '').trim();
    const authType = String(req.body?.authType ?? 'none');
    const secret = String(req.body?.secret ?? '').trim();
    const payload = req.body?.payload ?? {};

    if (!url || !isSafeExternalUrl(url)) {
      res.status(400).json({ ok: false, message: 'Connector endpoint URL is missing or invalid.' });
      return;
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (secret && authType === 'bearer') headers['Authorization'] = `Bearer ${secret}`;
      if (secret && authType === 'api-key') headers['x-api-key'] = secret;

      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          source: 'j-phone-agent',
          sent_at: new Date().toISOString(),
          ...payload,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      res.json({
        ok: response.ok,
        status: response.status,
        message: response.ok
          ? `Dispatched to connector (HTTP ${response.status}).`
          : `Connector rejected request (HTTP ${response.status}).`,
      });
    } catch (err: unknown) {
      res.status(502).json({
        ok: false,
        message: err instanceof Error ? err.message : 'Connector dispatch failed.',
      });
    }
  });

  // ---------------- Authenticated Workspace Sync Endpoints ----------------
  app.get('/api/workspace', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      await getOrCreateUser(uid, email);
      const workspace = await getWorkspaceForFirebaseUid(uid);
      res.json(workspace);
    } catch (error: unknown) {
      console.error('Failed to fetch workspace:', error);
      const message = error instanceof Error ? error.message : 'Failed to load workspace';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/workspace/sync', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const user = await getOrCreateUser(uid, email);
      const body = (req.body ?? {}) as WorkspacePayload;
      await upsertWorkspaceForUser(user.id, body);
      const workspace = await getWorkspaceForFirebaseUid(uid);
      res.json(workspace);
    } catch (error: unknown) {
      console.error('Failed to sync workspace:', error);
      const message = error instanceof Error ? error.message : 'Failed to sync workspace';
      res.status(500).json({ error: message });
    }
  });

  app.delete('/api/captures/:clientId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const clientId = String(req.params['clientId'] ?? '').trim();
      if (!clientId) {
        res.status(400).json({ error: 'Missing item ID' });
        return;
      }
      await deleteCaptureForFirebaseUid(uid, clientId);
      res.json({ ok: true });
    } catch (error: unknown) {
      console.error('Failed to delete capture:', error);
      const message = error instanceof Error ? error.message : 'Failed to delete item';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/captures/empty-trash', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const ids = Array.isArray(req.body?.clientIds)
        ? (req.body.clientIds as unknown[]).map(String)
        : [];
      await deleteTrashedCapturesForFirebaseUid(uid, ids);
      res.json({ ok: true });
    } catch (error: unknown) {
      console.error('Failed to empty trash:', error);
      const message = error instanceof Error ? error.message : 'Failed to empty trash';
      res.status(500).json({ error: message });
    }
  });

  if (process.env['NODE_ENV'] !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
