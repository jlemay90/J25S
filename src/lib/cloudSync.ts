import { CaptureItem, PersistedAppState } from '../types';
import { authFetch } from './firebase';

export interface RemoteWorkspaceResponse {
  captures: CaptureItem[];
  backendsConfig?: PersistedAppState['backendsConfig'];
  doordashSettings?: PersistedAppState['doordashSettings'];
  jokeCards?: PersistedAppState['jokeCards'];
}

/**
 * Merges local IndexedDB captures with authenticated account captures by ID,
 * keeping whichever version has the newer updatedAt timestamp.
 */
export function mergeCapturesByRecency(
  localCaptures: CaptureItem[],
  remoteCaptures: CaptureItem[]
): CaptureItem[] {
  const map = new Map<string, CaptureItem>();
  for (const item of remoteCaptures) {
    map.set(item.id, item);
  }
  for (const local of localCaptures) {
    const existing = map.get(local.id);
    if (!existing) {
      map.set(local.id, local);
    } else {
      const localTime = new Date(local.updatedAt).getTime() || 0;
      const remoteTime = new Date(existing.updatedAt).getTime() || 0;
      if (localTime >= remoteTime) {
        map.set(local.id, local);
      }
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

export async function syncWorkspaceWithAccount(
  localState: PersistedAppState
): Promise<RemoteWorkspaceResponse> {
  const res = await authFetch('/api/workspace/sync', {
    method: 'POST',
    body: JSON.stringify({
      captures: localState.captures,
      backendsConfig: localState.backendsConfig,
      doordashSettings: localState.doordashSettings,
      jokeCards: localState.jokeCards,
    }),
  });

  if (!res.ok) {
    const errData = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errData.error || 'Account sync unavailable right now.');
  }

  return (await res.json()) as RemoteWorkspaceResponse;
}

export async function fetchRemoteWorkspace(): Promise<RemoteWorkspaceResponse> {
  const res = await authFetch('/api/workspace');
  if (!res.ok) {
    const errData = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errData.error || 'Unable to load account items.');
  }
  return (await res.json()) as RemoteWorkspaceResponse;
}

export async function deleteRemoteCapture(clientId: string): Promise<void> {
  const res = await authFetch(`/api/captures/${encodeURIComponent(clientId)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const errData = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errData.error || 'Unable to remove item from account.');
  }
}

export async function emptyRemoteTrash(clientIds: string[]): Promise<void> {
  if (clientIds.length === 0) return;
  const res = await authFetch('/api/captures/empty-trash', {
    method: 'POST',
    body: JSON.stringify({ clientIds }),
  });
  if (!res.ok) {
    const errData = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errData.error || 'Unable to empty account trash.');
  }
}
