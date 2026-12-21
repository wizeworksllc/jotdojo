/** Housekeeping for sign-ins and agents. The MCP server runs it every ten minutes. */
import { and, lt, notExists, notLike, eq, sql } from "drizzle-orm";
import {
  authAccounts, authUsers, db, authMcpGrants as grants, authOauthAccessTokens, authOauthClientAssertions,
  authOauthClients, authOauthRefreshTokens, authSessions, authVerifications,
} from "@jotacular/db";
import { DAY } from "./config";
import { consented, drop, PENDING_MS, replaced } from "./grants";

/** A refresh revokes the old token a moment before it saves the new one, so a revoked token
 *  still counts for five minutes. */
const live = (table: typeof authOauthAccessTokens | typeof authOauthRefreshTokens) =>
  sql`EXISTS (SELECT 1 FROM ${table} t WHERE t.reference_id = ${grants.id}::text
    AND t.expires_at > now() AND (t.revoked IS NULL OR t.revoked > now() - interval '5 minutes'))`;

/** Every token of the grant ended, so the agent must sign in again anyway. */
const spent = sql`(NOT ${live(authOauthAccessTokens)} AND NOT ${live(authOauthRefreshTokens)})`;

/** Registration is open to the internet, so a client nobody connected goes after a day. One
 *  that somebody did connect stays half a year, and can come back without being added again. */
async function dropUnusedClients(now: number): Promise<void> {
  const used = new Date(now - 180 * DAY * 1000).toISOString();
  await db.delete(authOauthClients).where(and(
    lt(authOauthClients.createdAt, new Date(now - DAY * 1000)),
    sql`(${authOauthClients.lastGrantAt} IS NULL OR ${authOauthClients.lastGrantAt} < ${used})`,
    sql`NOT EXISTS (SELECT 1 FROM ${grants} g WHERE g.client_id = ${authOauthClients.clientId})`,
  ));
}

/** A first sign-in that stopped between its two rows. Left there, the address looks taken and
 *  that person could never sign in. The next sign-in makes both again, with the same id. */
async function dropHalfSignIns(now: number): Promise<void> {
  await db.delete(authUsers).where(and(
    lt(authUsers.createdAt, new Date(now - 5 * 60_000)),
    notLike(authUsers.googleSub, "dev:%"),
    notExists(db.select({ id: authAccounts.id }).from(authAccounts)
      .where(eq(authAccounts.userId, authUsers.id))),
  ));
}

export async function cleanUp(): Promise<void> {
  const now = new Date();
  const waited = lt(grants.createdAt, new Date(now.getTime() - PENDING_MS));
  await drop(sql`(${replaced} OR (${waited} AND (NOT ${consented} OR ${spent})))`);

  // The answer kept for a repeated refresh can be decrypted. Its time is over.
  await db.update(authOauthRefreshTokens).set({ rotationReplayResponse: null })
    .where(lt(authOauthRefreshTokens.rotationReplayExpiresAt, now));
  for (const table of [
    authOauthAccessTokens, authOauthRefreshTokens, authOauthClientAssertions,
    authSessions, authVerifications,
  ]) {
    await db.delete(table).where(lt(table.expiresAt, now));
  }
  await dropUnusedClients(now.getTime());
  await dropHalfSignIns(now.getTime());
}

export function startCleanup(everyMs = 10 * 60_000): void {
  const run = () => void cleanUp().catch((err) => console.error("[auth] cleanup failed", err));
  setInterval(run, everyMs).unref();
  run();
}
