/** What a person sees on their account, and can take back. */
import { and, desc, eq, sql } from "drizzle-orm";
import { db, authMcpGrants as grants, authOauthClients } from "@jotacular/db";
import { Forbidden, listSpaces, type Actor } from "@jotacular/domain";
import { consented, drop, replaced } from "./grants";

export type Connection = {
  id: string;
  clientName: string | null;
  scopes: string[];
  /** Resolved so the page can say "your family notes", not a uuid. */
  spaceNames: string[];
  lastUsedAt: Date | null;
  createdAt: Date;
};

/** Every agent that can act for this person now, newest first. */
export async function listConnections(actor: Actor): Promise<Connection[]> {
  if (actor.type !== "user") throw new Forbidden();
  const [rows, spaces] = await Promise.all([
    db.select({
      id: grants.id, clientName: authOauthClients.name, scopes: grants.scopes,
      spaceIds: grants.spaceIds, lastUsedAt: grants.lastUsedAt, createdAt: grants.createdAt,
    })
      .from(grants)
      .innerJoin(authOauthClients, eq(authOauthClients.clientId, grants.clientId))
      .where(and(eq(grants.userId, actor.userId), consented, sql`NOT ${replaced}`))
      .orderBy(desc(grants.createdAt)),
    listSpaces(actor),
  ]);
  const names = new Map(spaces.map((s) => [s.id, s.name]));
  return rows.map(({ spaceIds, ...row }) => ({
    ...row,
    spaceNames: spaceIds.map((id) => names.get(id) ?? "a space you have left"),
  }));
}

/** Ends one connection at once: its tokens, its consent, and the grant. */
export async function revokeConnection(actor: Actor, id: string): Promise<void> {
  if (actor.type !== "user") throw new Forbidden();
  await drop(and(eq(grants.userId, actor.userId), sql`${grants.id}::text = ${id}`));
}
