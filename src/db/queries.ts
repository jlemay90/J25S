import { and, desc, eq } from 'drizzle-orm';
import type {
  CaptureItem,
  CategoryTag,
  ComedyPunchup,
  DoorDashSettings,
  ItemStatus,
  JokeCard,
  PortableBackendsConfig,
} from '../types.ts';
import { db } from './index.ts';
import { captures, userSettings, users } from './schema.ts';

export async function getOrCreateUser(uid: string, email: string) {
  try {
    const result = await db
      .insert(users)
      .values({ uid, email })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Unable to verify user profile. Please try again later.', { cause: error });
  }
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export interface WorkspacePayload {
  captures: CaptureItem[];
  backendsConfig?: PortableBackendsConfig;
  doordashSettings?: DoorDashSettings;
  jokeCards?: JokeCard[];
}

export async function getWorkspaceForFirebaseUid(uid: string): Promise<WorkspacePayload> {
  try {
    const captureRows = await db
      .select({
        clientId: captures.clientId,
        title: captures.title,
        rawText: captures.rawText,
        cleanedBulletsJson: captures.cleanedBulletsJson,
        comedyPunchupJson: captures.comedyPunchupJson,
        category: captures.category,
        status: captures.status,
        pinnedNow: captures.pinnedNow,
        aiModeUsed: captures.aiModeUsed,
        createdAtIso: captures.createdAtIso,
        updatedAtIso: captures.updatedAtIso,
        deletedAtIso: captures.deletedAtIso,
      })
      .from(captures)
      .innerJoin(users, eq(captures.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(captures.updatedAtIso));

    const settingsRows = await db
      .select({
        backendsConfigJson: userSettings.backendsConfigJson,
        doordashSettingsJson: userSettings.doordashSettingsJson,
        jokeCardsJson: userSettings.jokeCardsJson,
      })
      .from(userSettings)
      .innerJoin(users, eq(userSettings.userId, users.id))
      .where(eq(users.uid, uid));

    const mappedCaptures: CaptureItem[] = captureRows.map((row) => ({
      id: row.clientId,
      title: row.title,
      rawText: row.rawText,
      cleanedBullets: safeJsonParse<string[]>(row.cleanedBulletsJson, []),
      comedyPunchup: safeJsonParse<ComedyPunchup | undefined>(row.comedyPunchupJson, undefined),
      category: row.category as CategoryTag,
      status: row.status as ItemStatus,
      pinnedNow: row.pinnedNow,
      aiModeUsed: row.aiModeUsed as CaptureItem['aiModeUsed'],
      createdAt: row.createdAtIso,
      updatedAt: row.updatedAtIso,
      deletedAt: row.deletedAtIso ?? null,
    }));

    const settingRow = settingsRows[0];
    return {
      captures: mappedCaptures,
      backendsConfig: settingRow
        ? safeJsonParse<PortableBackendsConfig | undefined>(settingRow.backendsConfigJson, undefined)
        : undefined,
      doordashSettings: settingRow
        ? safeJsonParse<DoorDashSettings | undefined>(settingRow.doordashSettingsJson, undefined)
        : undefined,
      jokeCards: settingRow
        ? safeJsonParse<JokeCard[] | undefined>(settingRow.jokeCardsJson, undefined)
        : undefined,
    };
  } catch (error) {
    console.error('Database workspace fetch failed:', error);
    throw new Error('Unable to load saved items right now.', { cause: error });
  }
}

export async function upsertWorkspaceForUser(
  userId: number,
  payload: WorkspacePayload
): Promise<void> {
  try {
    if (Array.isArray(payload.captures) && payload.captures.length > 0) {
      for (const item of payload.captures) {
        if (!item || typeof item.id !== 'string' || !item.id.trim()) continue;
        await db
          .insert(captures)
          .values({
            userId,
            clientId: item.id,
            title: String(item.title || 'Untitled'),
            rawText: String(item.rawText || ''),
            cleanedBulletsJson: JSON.stringify(Array.isArray(item.cleanedBullets) ? item.cleanedBullets : []),
            comedyPunchupJson: item.comedyPunchup ? JSON.stringify(item.comedyPunchup) : null,
            category: String(item.category || 'Idea'),
            status: String(item.status || 'open'),
            pinnedNow: Boolean(item.pinnedNow),
            aiModeUsed: String(item.aiModeUsed || 'manual'),
            createdAtIso: String(item.createdAt || new Date().toISOString()),
            updatedAtIso: String(item.updatedAt || new Date().toISOString()),
            deletedAtIso: item.deletedAt ? String(item.deletedAt) : null,
          })
          .onConflictDoUpdate({
            target: [captures.userId, captures.clientId],
            set: {
              title: String(item.title || 'Untitled'),
              rawText: String(item.rawText || ''),
              cleanedBulletsJson: JSON.stringify(Array.isArray(item.cleanedBullets) ? item.cleanedBullets : []),
              comedyPunchupJson: item.comedyPunchup ? JSON.stringify(item.comedyPunchup) : null,
              category: String(item.category || 'Idea'),
              status: String(item.status || 'open'),
              pinnedNow: Boolean(item.pinnedNow),
              aiModeUsed: String(item.aiModeUsed || 'manual'),
              updatedAtIso: String(item.updatedAt || new Date().toISOString()),
              deletedAtIso: item.deletedAt ? String(item.deletedAt) : null,
            },
          });
      }
    }

    if (payload.backendsConfig && payload.doordashSettings && payload.jokeCards) {
      await db
        .insert(userSettings)
        .values({
          userId,
          backendsConfigJson: JSON.stringify(payload.backendsConfig),
          doordashSettingsJson: JSON.stringify(payload.doordashSettings),
          jokeCardsJson: JSON.stringify(payload.jokeCards),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: userSettings.userId,
          set: {
            backendsConfigJson: JSON.stringify(payload.backendsConfig),
            doordashSettingsJson: JSON.stringify(payload.doordashSettings),
            jokeCardsJson: JSON.stringify(payload.jokeCards),
            updatedAt: new Date(),
          },
        });
    }
  } catch (error) {
    console.error('Database workspace upsert failed:', error);
    throw new Error('Unable to save changes right now.', { cause: error });
  }
}

export async function deleteCaptureForFirebaseUid(uid: string, clientId: string): Promise<void> {
  try {
    const userRows = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.uid, uid));
    const userRow = userRows[0];
    if (!userRow) return;

    await db
      .delete(captures)
      .where(and(eq(captures.userId, userRow.id), eq(captures.clientId, clientId)));
  } catch (error) {
    console.error('Database capture delete failed:', error);
    throw new Error('Unable to remove item right now.', { cause: error });
  }
}

export async function deleteTrashedCapturesForFirebaseUid(uid: string, clientIds: string[]): Promise<void> {
  try {
    if (clientIds.length === 0) return;
    const userRows = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.uid, uid));
    const userRow = userRows[0];
    if (!userRow) return;

    for (const cid of clientIds) {
      await db
        .delete(captures)
        .where(and(eq(captures.userId, userRow.id), eq(captures.clientId, cid)));
    }
  } catch (error) {
    console.error('Database empty trash failed:', error);
    throw new Error('Unable to empty trash right now.', { cause: error });
  }
}
