/** The second half of smoke-oauth.ts: replacing, reuse, signing out, a client's own site going
 *  away, a person who comes back, and housekeeping. */
import { sql } from "drizzle-orm";
import { db } from "@jotacular/db";
import { asUser, upsertUserFromGoogle } from "@jotacular/domain";
import { checkAgentToken, cleanUp, listConnections } from "../src/index";
import {
  auth, connectAgent, newClient, open, refresh, requestFor, signInAs, type Browser,
} from "../testing/index";
import { check, refused } from "./checks";

const works = async (token: string) => (await checkAgentToken(auth, token)).ok;

async function replacing(person: Browser, client: string) {
  console.log("\nconnecting again");
  const first = await connectAgent(person, client);
  // Asked, and closed the tab.
  await open(requestFor(client), person);
  check("only asking again changes nothing", await works(first.access_token));
  const second = await connectAgent(person, client, { scopes: ["notes:read", "notes:append"] });
  check("a new connection replaces the old one",
    await works(second.access_token) && !(await works(first.access_token)));
  check("...and is listed once", (await listConnections(asUser(person.userId))).length === 1);
  return second;
}

async function reuse(person: Browser) {
  console.log("\nan old refresh token turns up");
  const [laptop, phone] = [await newClient("Laptop"), await newClient("Phone")];
  const stolen = await connectAgent(person, laptop);
  const other = await connectAgent(person, phone);
  const { body: renewed } = await refresh(laptop, stolen.refresh_token);
  await db.execute(sql`UPDATE auth_oauth_refresh_tokens
    SET rotation_replay_expires_at = now() - interval '1 minute' WHERE rotated_at IS NOT NULL`);
  check("it is refused", (await refresh(laptop, stolen.refresh_token)).body.error === "invalid_grant");
  check("...and its connection ends", !(await works(renewed.access_token)));
  check("...and no other", await works(other.access_token));
}

async function signingOut(person: Browser, client: string) {
  console.log("\nsigning out");
  const tokens = await connectAgent(person, client);
  await auth.api.signOut({ headers: new Headers({ cookie: person.cookie }) });
  check("the browser is signed out",
    await auth.api.getSession({ headers: new Headers({ cookie: person.cookie }) }) === null);
  const { body: next, status } = await refresh(client, tokens.refresh_token);
  check("the agent stays", status === 200 && await works(next.access_token), next);
}

async function people() {
  console.log("\na person who was here before");
  const id = `was-${Date.now()}`;
  const before = await upsertUserFromGoogle({
    googleSub: id, email: `${id}@example.test`, displayName: "Before",
  });
  const now = await signInAs({ googleSub: id, email: `${id}@example.test`, displayName: "After" });
  check("keeps their account and notes", now.userId === before.id);
  check("somebody else with that address does not get it",
    await refused(() => signInAs({ googleSub: `${id}-other`, email: `${id}@example.test` })));
}

async function housekeeping(client: string, tokens: string) {
  console.log("\nhousekeeping");
  const unused = await newClient("Unused");
  const has = async (id: string) =>
    [...await db.execute(sql`SELECT 1 FROM auth_oauth_clients WHERE client_id = ${id}`)].length === 1;
  await db.execute(sql`UPDATE auth_oauth_clients SET created_at = now() - interval '2 days'
    WHERE client_id IN (${unused}, ${client})`);
  await db.execute(sql`UPDATE auth_mcp_grants SET created_at = now() - interval '1 hour'`);
  await cleanUp();
  check("a client nobody connected goes", !(await has(unused)));
  check("one in use stays, and so does its connection", await has(client) && await works(tokens));
}

export async function theRest(person: Browser, client: string): Promise<void> {
  await replacing(person, client);
  await reuse(person);
  await signingOut(person, client);
  await people();
  const stamp = Date.now();
  const last = await signInAs({ googleSub: `ol-${stamp}`, email: `ol-${stamp}@example.test` });
  await housekeeping(client, (await connectAgent(last, client)).access_token);
}
