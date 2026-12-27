/**
 * Strictly device-local secret vault for optional BYOK API keys / connector tokens.
 * Stored separately from PersistedAppState so portable JSON backups and cloud sync
 * NEVER include raw credentials or API keys.
 */

const VAULT_KEY = 'j_phone_agent_local_vault_v1';

interface LocalSecretVault {
  cloudApiKey?: string;
  connectorSecrets: Record<string, string>;
}

function readVault(): LocalSecretVault {
  if (typeof window === 'undefined') return { connectorSecrets: {} };
  try {
    const raw = window.localStorage.getItem(VAULT_KEY);
    if (!raw) return { connectorSecrets: {} };
    const parsed = JSON.parse(raw) as Partial<LocalSecretVault>;
    return {
      cloudApiKey: typeof parsed.cloudApiKey === 'string' ? parsed.cloudApiKey : undefined,
      connectorSecrets:
        parsed.connectorSecrets && typeof parsed.connectorSecrets === 'object'
          ? parsed.connectorSecrets
          : {},
    };
  } catch {
    return { connectorSecrets: {} };
  }
}

function writeVault(vault: LocalSecretVault): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VAULT_KEY, JSON.stringify(vault));
  } catch {
    // Ignore storage errors
  }
}

export function maskSecretHint(secret: string): string {
  const trimmed = secret.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 6) return '••••••';
  return `••••${trimmed.slice(-4)}`;
}

export function getLocalCloudApiKey(): string {
  return readVault().cloudApiKey ?? '';
}

export function setLocalCloudApiKey(key: string): string {
  const vault = readVault();
  const trimmed = key.trim();
  if (trimmed) {
    vault.cloudApiKey = trimmed;
  } else {
    delete vault.cloudApiKey;
  }
  writeVault(vault);
  return maskSecretHint(trimmed);
}

export function getConnectorSecret(connectorId: string): string {
  return readVault().connectorSecrets[connectorId] ?? '';
}

export function setConnectorSecret(connectorId: string, secret: string): string {
  const vault = readVault();
  const trimmed = secret.trim();
  if (trimmed) {
    vault.connectorSecrets[connectorId] = trimmed;
  } else {
    delete vault.connectorSecrets[connectorId];
  }
  writeVault(vault);
  return maskSecretHint(trimmed);
}

export function removeConnectorSecret(connectorId: string): void {
  const vault = readVault();
  delete vault.connectorSecrets[connectorId];
  writeVault(vault);
}
