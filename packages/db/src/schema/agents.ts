/** The agents a person let in, and what each may do. ADR-021, ADR-139. */
import { pgTable, uuid, text, timestamp, index, uniqueIndex } from "drizzle-orm/pg-core";
import { spaces, users } from "./identity";
import { authUsers } from "./auth";
import { authOauthClients } from "./auth-oauth";

/** One person's link to one application. Comments and revisions name this row, so it stays
 *  after a disconnect. */
export const mcpClients = pgTable("mcp_clients", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  clientName: text("client_name"),
  clientId: text("client_id").notNull(),
  registrationSource: text("registration_source"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

export const mcpGrants = pgTable("mcp_grants", {
  id: uuid("id").primaryKey().defaultRandom(),
  mcpClientId: uuid("mcp_client_id").notNull()
    .references(() => mcpClients.id, { onDelete: "cascade" }),
  spaceId: uuid("space_id").notNull().references(() => spaces.id, { onDelete: "cascade" }),
  scopes: text("scopes").array().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
}, (t) => [uniqueIndex("mcp_grants_client_space_idx").on(t.mcpClientId, t.spaceId)]);

/** What one person let one agent do. THIS is the permission, read again on every call: consents
 *  and tokens only point here, through `reference_id`. */
export const authMcpGrants = pgTable("auth_mcp_grants", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => authUsers.id, { onDelete: "cascade" }),
  clientId: text("client_id").notNull()
    .references(() => authOauthClients.clientId, { onDelete: "cascade" }),
  /** The browser session that approved it. A grant outlives a sign-out. */
  sessionId: text("session_id").notNull(),
  mcpClientId: uuid("mcp_client_id").notNull()
    .references(() => mcpClients.id, { onDelete: "cascade" }),
  scopes: text("scopes").array().notNull(),
  spaceIds: uuid("space_ids").array().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
}, (t) => [
  index("auth_mcp_grants_user_id_idx").on(t.userId),
  index("auth_mcp_grants_client_id_idx").on(t.clientId),
  index("auth_mcp_grants_session_id_idx").on(t.sessionId),
]);
