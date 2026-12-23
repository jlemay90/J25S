import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const captures = pgTable(
  'captures',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    clientId: text('client_id').notNull(),
    title: text('title').notNull(),
    rawText: text('raw_text').notNull(),
    cleanedBulletsJson: text('cleaned_bullets_json').notNull(),
    comedyPunchupJson: text('comedy_punchup_json'),
    category: text('category').notNull(),
    status: text('status').notNull(),
    pinnedNow: boolean('pinned_now').notNull().default(false),
    aiModeUsed: text('ai_mode_used').notNull().default('manual'),
    createdAtIso: text('created_at_iso').notNull(),
    updatedAtIso: text('updated_at_iso').notNull(),
    deletedAtIso: text('deleted_at_iso'),
  },
  (table) => [uniqueIndex('captures_user_client_idx').on(table.userId, table.clientId)]
);

export const userSettings = pgTable('user_settings', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  backendsConfigJson: text('backends_config_json').notNull(),
  doordashSettingsJson: text('doordash_settings_json').notNull(),
  jokeCardsJson: text('joke_cards_json').notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const usersRelations = relations(users, ({ many, one }) => ({
  captures: many(captures),
  settings: one(userSettings, {
    fields: [users.id],
    references: [userSettings.userId],
  }),
}));

export const capturesRelations = relations(captures, ({ one }) => ({
  author: one(users, {
    fields: [captures.userId],
    references: [users.id],
  }),
}));
