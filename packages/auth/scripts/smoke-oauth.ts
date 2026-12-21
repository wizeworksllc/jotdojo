/**
 * An agent's sign-in, end to end, against a real Postgres. ADR-139.
 *
 * Better Auth does the protocol. What is ours is the choice a person made, and that every
 * token stops the moment that choice does. The pages are smoke-oauth-http.ts's job.
 */
import { getAuthTables } from "better-auth/db";
import { getTableColumns } from "drizzle-orm";
import { asUser, createNote, defaultSpaceId, getNote, listNotes, listSpaces } from "@jotacular/domain";
import {
  checkAgentToken, listConnections, OAUTH_SCOPES, readAgentRequest, revokeConnection, TABLES,
} from "../src/index";
import {
  allow, auth, connectAgent, exchange, newClient, open, refresh, register, requestFor, signInAs,
} from "../testing/index";
import { check, finish, refused } from "./checks";
import { theRest } from "./smoke-oauth-ends";

const stamp = Date.now();
const alice = await signInAs({ googleSub: `oa-${stamp}`, email: `oa-${stamp}@example.test`, displayName: "Ada" });
const bob = await signInAs({ googleSub: `ob-${stamp}`, email: `ob-${stamp}@example.test`, displayName: "Bo" });
const A = asUser(alice.userId);
const personal = await defaultSpaceId(A);
const bobs = await defaultSpaceId(asUser(bob.userId));
const note = await createNote(A, personal, "Ring the marina");

const agentOf = async (token: string) => {
  const found = await checkAgentToken(auth, token);
  if (!found.ok) throw new Error(`Refused: ${found.why}`);
  return found.actor;
};
const works = async (token: string) => (await checkAgentToken(auth, token)).ok;

console.log("\nthe tables");
for (const [model, { fields }] of Object.entries(getAuthTables(auth.options))) {
  const table = TABLES[model as keyof typeof TABLES];
  const columns = table ? Object.keys(getTableColumns(table)) : [];
  const missing = Object.keys(fields).filter((f) => !columns.includes(f));
  check(`${model} has every column Better Auth writes`, Boolean(table) && missing.length === 0, missing);
}

console.log("\nregistering");
const client = await newClient("Claude (smoke)");
check("a javascript: address is refused",
  (await register({ client_name: "Bad", redirect_uris: ["javascript:alert(1)"] })).status === 400);
check("a client cannot act without a person", (await register({
  client_name: "Robot", redirect_uris: ["https://a.example/cb"], grant_types: ["client_credentials"],
})).status === 400);

console.log("\nasking");
const signedOut = await open(requestFor(client));
check("a signed-out person goes to sign in", signedOut.pathname === "/oauth/sign-in", signedOut.href);
const page = await open(requestFor(client), alice);
check("a signed-in person goes to the choice", page.pathname === "/oauth/consent", page.href);
const asked = await readAgentRequest(auth, page.search.slice(1));
check("...which knows the name and where the answer goes",
  asked?.clientName === "Claude (smoke)" && asked.destination === "claude.ai" && !asked.attested, asked);
const forged = page.search.slice(1).replace("claude.ai", "evil.example");
check("a changed request is nobody's", await readAgentRequest(auth, forged) === null);
const old = (await open(requestFor(client, { scope: "notes:read notes:append" }), alice));
check("an agent that asks for the old scopes gets there too", old.pathname === "/oauth/consent", old.href);
const silent = await open(requestFor(client, { prompt: "none" }), alice);
check("...and 'show no page' never works", silent.searchParams.get("error") === "consent_required", silent.href);
for (const [what, extra] of [
  ["without PKCE", { code_challenge: "", code_challenge_method: "" }],
  ["for another server", { resource: "https://mcp.kanninja.com" }],
  ["to another address", { redirect_uri: "https://evil.example/cb" }],
] as const) {
  const to = await open(requestFor(client, extra), alice);
  check(`a request ${what} gets no choice`, to.pathname !== "/oauth/consent" && !to.host.includes("evil"), to.href);
}

console.log("\nchoosing");
check("a space of somebody else cannot be given away",
  await refused(() => allow(page, alice, { scopes: ["notes:read"], spaceIds: [personal, bobs] })));
const none = await allow(page, alice, { scopes: ["notes:read"], spaceIds: [] });
check("no space means no", none.searchParams.get("error") === "access_denied", none.href);
const back = await allow(await open(requestFor(client), alice), alice,
  { scopes: ["notes:read", "made:up"], spaceIds: [personal] });
check("yes sends the browser back with a code and its state",
  Boolean(back.searchParams.get("code")) && back.searchParams.get("state") === "s+1", back.href);
check("the wrong PKCE verifier is refused",
  (await exchange(client, back, { code_verifier: "x".repeat(50) })).status >= 400);

console.log("\nthe tokens");
const again = await allow(await open(requestFor(client), alice), alice,
  { scopes: ["notes:read"], spaceIds: [personal] });
const { body: tokens } = await exchange(client, again);
check("they last an hour, and say so", tokens.expires_in === 3600, tokens);
const agent = await agentOf(tokens.access_token);
check("they make an agent with what was allowed, and no more",
  agent.type === "agent" && agent.scopes.join() === "notes:read" && agent.spaceIds.join() === personal, agent);
check("it reads the space", (await listNotes(agent, personal)).length === 1);
check("...and sees that one only", (await listSpaces(agent)).length === 1);
check("it cannot write", await refused(() => createNote(agent, personal, "from an agent")));
check("nonsense is not current",
  JSON.stringify(await checkAgentToken(auth, "jot_at_nonsense")) === '{"ok":false,"why":"not_current"}');
const elsewhere = await connectAgent(bob, client);
check("another person's agent cannot read the note",
  await refused(async () => getNote(await agentOf(elsewhere.access_token), note.id)));

console.log("\nrefreshing");
const { body: next } = await refresh(client, tokens.refresh_token);
check("a refresh gives new tokens",
  next.access_token !== tokens.access_token && next.refresh_token !== tokens.refresh_token, next);
check("...that work", await works(next.access_token));
check("the same refresh again, its answer lost, gives the same answer",
  (await refresh(client, tokens.refresh_token)).body.access_token === next.access_token);

console.log("\nthe account page");
const shown = await listConnections(A);
check("the connection is there once", shown.length === 1 && shown[0]?.clientName === "Claude (smoke)", shown);
check("a stranger cannot end it", await revokeConnection(asUser(bob.userId), shown[0]!.id)
  .then(() => works(next.access_token)));
await revokeConnection(A, shown[0]!.id);
check("ending it ends the token at once", !(await works(next.access_token)));
check("...and the refresh", (await refresh(client, next.refresh_token)).status >= 400);
check("...and leaves the other person's alone", await works(elsewhere.access_token));
check("the next request asks again", (await open(requestFor(client), alice)).pathname === "/oauth/consent");
check("agents ask for two scopes in all", OAUTH_SCOPES.join(" ") === "jotacular:mcp offline_access");

await theRest(alice, client);
finish("oauth smoke");
