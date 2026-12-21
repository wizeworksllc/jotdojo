/** What a person let an agent do, from the consent page to the last call. ADR-139. */
import { and, desc, eq, gt, inArray, isNull, sql, type SQL } from "drizzle-orm";
import {
  db, withActor, authMcpGrants as grants, authOauthAccessTokens, authOauthClients,
  authOauthConsents, authOauthRefreshTokens, mcpClients,
} from "@jotacular/db";
import type { Scope } from "./config";

/** How long a choice on the consent page waits for its consent. */
export const PENDING_MS = 10 * 60_000;

/** A grant counts once Better Auth tied a consent to it. */
export const consented = sql`EXISTS (SELECT 1 FROM ${authOauthConsents} k
  WHERE k.reference_id = ${grants.id}::text)`;

/** A newer, approved grant took its place. A registered client id is one installation; an
 *  https id is the same on every computer, so there only the same browser replaces. */
export const replaced = sql`EXISTS (SELECT 1 FROM ${grants} n
  JOIN ${authOauthConsents} k ON k.reference_id = n.id::text
  WHERE n.user_id = ${grants.userId} AND n.client_id = ${grants.clientId}
  AND (n.client_id NOT LIKE 'https://%' OR n.session_id = ${grants.sessionId})
  AND (n.created_at, n.id) > (${grants.createdAt}, ${grants.id}))`;

/** Ends grants with their tokens and consents, so the agent has to ask again. */
export async function drop(where: SQL | undefined): Promise<number> {
  return db.transaction(async (tx) => {
    const rows = await tx.select({ id: grants.id }).from(grants).where(where).for("update");
    const ids = rows.map((r) => r.id);
    if (ids.length === 0) return 0;
    for (const table of [authOauthAccessTokens, authOauthRefreshTokens, authOauthConsents]) {
      await tx.delete(table).where(inArray(table.referenceId, ids));
    }
    await tx.delete(grants).where(inArray(grants.id, ids));
    return ids.length;
  });
}

/** The person's link to the application, which comments and revisions name. ADR-021. */
async function linkConnection(userId: string, clientId: string): Promise<string> {
  const [client] = await db.select({ name: authOauthClients.name }).from(authOauthClients)
    .where(eq(authOauthClients.clientId, clientId)).limit(1);
  const clientName = client?.name ?? null;
  return withActor(userId, async (tx) => {
    const mine = and(eq(mcpClients.userId, userId), eq(mcpClients.clientId, clientId));
    await tx.insert(mcpClients).values({
      userId, clientId, clientName,
      registrationSource: clientId.startsWith("https://") ? "cimd" : "dcr",
    }).onConflictDoNothing();
    const [row] = await tx.select({ id: mcpClients.id }).from(mcpClients).where(mine).limit(1);
    if (!row) throw new Error("The connection was not saved");
    return row.id;
  });
}

export type Choice = {
  userId: string; clientId: string; sessionId: string; scopes: Scope[]; spaceIds: string[];
};

/** Saves the choice, just before the consent. What it replaces ends in `settle`, after. */
export async function saveChoice(choice: Choice): Promise<void> {
  // Only an unapproved choice of this browser goes now: if the consent then
  // fails, the person must not end up with nothing.
  await drop(and(
    eq(grants.userId, choice.userId), eq(grants.clientId, choice.clientId),
    eq(grants.sessionId, choice.sessionId), sql`NOT ${consented}`,
  ));
  const mcpClientId = await linkConnection(choice.userId, choice.clientId);
  await db.update(authOauthClients).set({ lastGrantAt: new Date() })
    .where(eq(authOauthClients.clientId, choice.clientId));
  await db.insert(grants).values({ ...choice, mcpClientId });
}

/** The choice this browser just made for this client, for the consent to point at. */
export async function pendingChoice(
  sessionId: string, clientId: string,
): Promise<string | undefined> {
  const [row] = await db.select({ id: grants.id }).from(grants)
    .where(and(
      eq(grants.sessionId, sessionId), eq(grants.clientId, clientId),
      gt(grants.createdAt, new Date(Date.now() - PENDING_MS)),
    ))
    .orderBy(desc(grants.createdAt)).limit(1);
  return row?.id;
}

/** After a consent: the connections it replaced end. */
export const settle = (userId: string) => drop(and(eq(grants.userId, userId), replaced));

/** The open grant behind a token, or null. Notes the use, at most once a minute. */
export async function openGrant(id: string, userId: string, clientId: string) {
  const [row] = await db.select({
    id: grants.id, mcpClientId: grants.mcpClientId, scopes: grants.scopes,
    spaceIds: grants.spaceIds, lastUsedAt: grants.lastUsedAt,
  })
    .from(grants)
    .innerJoin(authOauthClients, eq(authOauthClients.clientId, grants.clientId))
    .where(and(
      sql`${grants.id}::text = ${id}`, eq(grants.userId, userId), eq(grants.clientId, clientId),
      sql`${authOauthClients.disabled} IS NOT TRUE`, consented,
    )).limit(1);
  if (!row) return null;
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) {
    await db.update(grants).set({ lastUsedAt: new Date() }).where(eq(grants.id, row.id));
  }
  return row;
}

/** Which client an unexpired token belongs to, whatever Better Auth thought of it. */
export async function clientOfToken(hash: string): Promise<string | undefined> {
  const t = authOauthAccessTokens;
  const [row] = await db.select({ clientId: t.clientId }).from(t)
    .where(and(eq(t.token, hash), gt(t.expiresAt, new Date()), isNull(t.revoked))).limit(1);
  return row?.clientId;
}

/** Ends the connection of a refresh token that was replaced, and is past its second chance. */
export async function endReused(hash: string): Promise<void> {
  const t = authOauthRefreshTokens;
  await drop(sql`${grants.id}::text = (SELECT ${t.referenceId} FROM ${t}
    WHERE ${t.token} = ${hash} AND ${t.revoked} IS NOT NULL
    AND (${t.rotationReplayExpiresAt} IS NULL OR ${t.rotationReplayExpiresAt} < now()))`);
}
