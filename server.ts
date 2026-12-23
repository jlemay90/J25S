import * as dotenv from 'dotenv';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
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

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '2mb' }));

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
