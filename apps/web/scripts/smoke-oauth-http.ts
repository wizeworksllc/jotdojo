/**
 * An assistant connecting, over real HTTP, the way a real one does. ADR-139.
 *
 * `packages/auth/scripts/smoke-oauth.ts` proves the rules. This proves the wiring: the official
 * MCP client starts from one bare address, and a browser with no JavaScript presses the
 * buttons on the real pages. Needs the web app and the MCP server running.
 */
import { request } from "node:http";
import { UnauthorizedError, type OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { signInAs } from "@jotacular/auth/testing";

const WEB = process.env.APP_URL ?? "http://localhost:3400";
const MCP = process.env.MCP_RESOURCE ?? "http://localhost:3402";
const REDIRECT = "http://127.0.0.1:41999/callback";

let failures = 0;
const check = (label: string, ok: boolean, detail: unknown = "") => {
  console.log(`${ok ? "  ok  " : "  FAIL"}  ${label}${!ok && detail ? `  (${String(detail)})` : ""}`);
  if (!ok) failures++;
};

type Saved = {
  client?: Awaited<ReturnType<OAuthClientProvider["clientInformation"]>>;
  tokens?: Awaited<ReturnType<OAuthClientProvider["tokens"]>>;
  verifier?: string; asked?: URL;
};

/** What Claude keeps for one connector. */
function provider(saved: Saved): OAuthClientProvider {
  return {
    redirectUrl: REDIRECT,
    clientMetadata: {
      client_name: "HTTP Smoke Client", redirect_uris: [REDIRECT],
      grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    clientInformation: () => saved.client,
    saveClientInformation: (info) => { saved.client = info; },
    tokens: () => saved.tokens,
    saveTokens: (tokens) => { saved.tokens = tokens; },
    redirectToAuthorization: (url) => { saved.asked = url; },
    saveCodeVerifier: (verifier) => { saved.verifier = verifier; },
    codeVerifier: () => saved.verifier ?? "",
  };
}

const transport = (address: string, saved: Saved) =>
  new StreamableHTTPClientTransport(new URL(address), { authProvider: provider(saved) });

/** Connects until the assistant wants a browser. */
async function begin(address: string): Promise<Saved> {
  const saved: Saved = {};
  await new Client({ name: "smoke", version: "1.0.0" }).connect(transport(address, saved))
    .catch((err: unknown) => { if (!(err instanceof UnauthorizedError)) throw err; });
  return saved;
}

/** Whether a tool does its work for this assistant. */
async function mayUse(address: string, saved: Saved, name: string, args = {}): Promise<boolean> {
  const client = new Client({ name: "smoke", version: "1.0.0" });
  await client.connect(transport(address, saved));
  const { isError } = await client.callTool({ name, arguments: args });
  await client.close();
  return !isError;
}

/** A page, after our own redirects. It stops where the address leaves this host. */
async function visit(address: string | URL, cookie = ""): Promise<{ url: URL; html: string; res: Response }> {
  let url = new URL(address, WEB);
  for (let hops = 0; hops < 8; hops++) {
    const res = await fetch(url, { headers: { cookie }, redirect: "manual" });
    const html = await res.text();
    // Better Auth tells a `fetch` where to go in JSON, and a browser with a redirect.
    const json = res.headers.get("content-type")?.includes("json") ? JSON.parse(html) as { url?: string } : {};
    const to = res.headers.get("location") ?? json.url;
    if (!to) return { url, html, res };
    url = new URL(to, url);
    if (url.origin !== WEB) return { url, html: "", res };
  }
  throw new Error(`Too many redirects at ${url.href}`);
}

const plain = (s: string) => s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
const attribute = (tag: string, name: string) => {
  const found = new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
  return found === undefined ? undefined : plain(found);
};

/** Presses a button of the only form on the page, as it stands, plus what we tick. */
async function press(page: { url: URL; html: string }, label: string, cookie: string, tick: string[] = []) {
  const body = new FormData();
  for (const [tag] of page.html.matchAll(/<input [^>]*>/g)) {
    const [name, value] = [attribute(tag, "name"), attribute(tag, "value") ?? ""];
    const on = attribute(tag, "type") !== "checkbox" || /\schecked/.test(tag) || tick.includes(value);
    if (name && on) body.append(name, value);
  }
  const button = [...page.html.matchAll(/(<button [^>]*>)(?:<input [^>]*>)*([^<]*)/g)].find(([, , text]) => text === label)?.[1];
  if (!button) throw new Error(`No button ${label} on ${page.url.pathname}`);
  const name = attribute(button, "name");
  if (name) body.append(name, attribute(button, "value") ?? "");
  const res = await fetch(page.url, { method: "POST", body, headers: { cookie, origin: WEB }, redirect: "manual" });
  return new URL(res.headers.get("location") ?? `about:blank#${res.status}`, WEB);
}

const stamp = Date.now();
const { cookie } = await signInAs({
  googleSub: `ohttp-${stamp}`, email: `ohttp-${stamp}@example.test`, displayName: "Ada",
});

for (const address of [MCP, `${MCP}/mcp`]) {
  console.log(`\nconnecting from nothing but ${address}`);
  const saved = await begin(address);
  check("the assistant finds the sign-in", saved.asked?.pathname === "/api/auth/oauth2/authorize", saved.asked);
  const out = await visit(saved.asked!);
  const next = new URL(out.url.searchParams.get("next") ?? "/", WEB);
  check("a signed-out person signs in first", out.url.pathname === "/signin", out.url);
  check("...and then comes back to the request, unsigned",
    next.pathname === "/api/auth/oauth2/authorize" && !next.searchParams.has("sig"), next);

  const page = await visit(next, cookie);
  check("then they choose", page.url.pathname === "/oauth/consent" && page.html.includes("HTTP Smoke Client"), page.url);
  check("...on a page nobody can put in a frame", page.res.headers.get("x-frame-options") === "DENY");
  const back = await press(page, "Allow", cookie);
  check("Allow goes back to the assistant with a code",
    back.href.startsWith(REDIRECT) && Boolean(back.searchParams.get("code")), back);
  await transport(address, saved).finishAuth(back.searchParams.get("code") ?? "");
  check("it can read, as allowed", await mayUse(address, saved, "list_notes"));
  check("it cannot write, which was not", !(await mayUse(address, saved, "create_note", { text: "x" })));
}

console.log("\nsaying no");
const asked = (await begin(MCP)).asked!;
const cancelled = await press(await visit(asked, cookie), "Cancel", cookie);
check("Cancel goes back with access_denied", cancelled.searchParams.get("error") === "access_denied", cancelled);

console.log("\nrequests that go nowhere");
const changed = (change: Record<string, string>) => {
  const url = new URL(asked);
  for (const [name, value] of Object.entries(change)) url.searchParams.set(name, value);
  return visit(url, cookie);
};
const evil = await changed({ redirect_uri: "https://evil.example/cb" });
check("another address to answer to ends on our page",
  evil.url.pathname === "/oauth/error" && evil.html.includes("Nothing was granted"), evil.url);
const stranger = await changed({ client_id: "nobody" });
check("...and so does an unknown application", stranger.html.includes("could not be verified"), stranger.url);
const unsigned = await visit("/oauth/consent?client_id=x&redirect_uri=https%3A%2F%2Fevil.example", cookie);
check("a request nobody signed has no Allow button", !unsigned.html.includes(">Allow<"));

console.log("\nwhat is open to the internet");
const statusOf = (path: string, method = "GET", headers: Record<string, string> = {}, host = WEB) =>
  new Promise<number>((resolve, reject) => {
    // node:http, because fetch would tidy a path like `/./` before it is sent.
    const { hostname, port } = new URL(host);
    request({ hostname, port, path, method, headers }, (r) => resolve(r.resume().statusCode ?? 0))
      .on("error", reject).end();
  });
for (const path of ["get-session", "oauth2/get-consents", "./oauth2/get-consents", "%2e/oauth2/get-consents", "mcp/verify", "dev/sign-in"]) {
  const status = await statusOf(`/api/auth/${path}`, "GET", { cookie });
  check(`/api/auth/${path} is not`, status === 404 || (status >= 300 && status < 400), status);
}
check("dev sign-in cannot be posted to", await statusOf("/api/auth/dev/sign-in", "POST") === 404);
check("an assistant in a web page may ask for a token",
  await statusOf("/api/auth/oauth2/token", "OPTIONS", { origin: "https://claude.ai" }) === 204);
const old = await fetch(`${WEB}/oauth/token`, { method: "POST", body: new URLSearchParams({ grant_type: "refresh_token" }) });
check("a request nobody can read is refused", await statusOf("//", "POST", {}, MCP) === 400);
check("...and the assistant server is still there", await statusOf("/health", "GET", {}, MCP) === 200);

console.log("\none visitor cannot use up everybody's limit");
const knock = (visitor: string) => statusOf("/api/auth/oauth2/register", "POST", {
  "x-client-ip": visitor, "x-forwarded-for": `${visitor}, 172.64.0.1`, "content-type": "application/json",
});
const knocks: number[] = [];
for (let i = 0; i < 61; i++) knocks.push(await knock("198.51.100.7"));
check("sixty in a minute is enough for one", knocks[59] !== 429 && knocks[60] === 429, knocks.slice(-2));
check("...and the next visitor is let in", await knock("198.51.100.8") !== 429);

console.log("\nthe old address");
check("the old token address says: sign in again",
  ((await old.json()) as { error?: string }).error === "invalid_grant");

console.log(failures === 0 ? "\noauth http smoke: all checks passed" : `\noauth http smoke: ${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
