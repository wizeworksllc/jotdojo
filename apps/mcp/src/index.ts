// FIRST: WizeLens patches node:http and fetch before anything else loads.
import { traced } from "./wizelens.js";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  appUrl, checkAgentToken, createAuth, mcpUrl, OAUTH_SCOPES, startCleanup,
  type TokenCheck, type TokenRefusal,
} from "@jotacular/auth";
import { DomainError, type Actor } from "@jotacular/domain";
import { registerTools } from "./tools.js";

const PORT = Number(process.env.MCP_PORT ?? 3402);
const auth = createAuth();

/**
 * Two causes with opposite fixes, so two sentences. A wrong address is the
 * agent's to correct; a token that is not current must never be retried as-is.
 * Issue 024.
 */
const REFUSED: Record<TokenRefusal, string> = {
  wrong_server: "That token was issued for a different server. Check the address you connected to.",
  not_current: "That token is not current. Refresh it — if the refresh is refused too, the person has disconnected you.",
};

const json = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(body));
};

const METADATA = "/.well-known/oauth-protected-resource";
const OPEN = { "access-control-allow-origin": "*" };

/** RFC 9728. It points at the sign-in server, which is the web app: signing in needs a person,
 *  and their session lives there. `resource` must be the address the agent was given. */
function protectedResource(res: ServerResponse, path: string): void {
  json(res, 200, {
    resource: mcpUrl() + path,
    resource_name: "Jotacular",
    authorization_servers: [`${appUrl()}/api/auth`],
    scopes_supported: OAUTH_SCOPES,
    bearer_methods_supported: ["header"],
  }, { ...OPEN, "cache-control": "public, max-age=300" });
}

/** Older agents look for the sign-in server's own description on this host. */
async function signInServer(res: ServerResponse): Promise<void> {
  try {
    const answer = await fetch(`${appUrl()}/.well-known/oauth-authorization-server/api/auth`,
      { signal: AbortSignal.timeout(5000) });
    if (!answer.ok) throw new Error(`status ${answer.status}`);
    json(res, 200, await answer.json(), OPEN);
  } catch (err) {
    console.error("[auth] the sign-in server did not answer", err);
    json(res, 502, { error: "unavailable" }, OPEN);
  }
}

/** The server one request talks to, holding only what this actor may do. */
function serverFor(actor: Actor): McpServer {
  const mcp = new McpServer(
    { name: "jotacular", version: "0.1.0" },
    {
      instructions:
        "Jotacular holds the user's captured notes -- typed, handwritten, spoken and " +
        "photographed. A note is the user's own words, and handwriting is kept as " +
        "strokes, so a page can be looked at as well as read. Comments are the record " +
        "of anything said about a note; every agent write is attributed and revertible.",
    },
  );
  registerTools(mcp as never, actor);
  return mcp;
}

/** The 401 says where to sign in, which is how an agent begins. `invalid_token` only when there
 *  was one: it tells the agent to refresh. */
function unauthorized(res: ServerResponse, path: string, message: string, had: boolean): void {
  const challenge = [
    `resource_metadata="${mcpUrl()}${METADATA}${path}"`,
    `scope="${OAUTH_SCOPES.join(" ")}"`,
    ...(had ? ['error="invalid_token"'] : []),
  ];
  json(res, 401, { error: "unauthorized", error_description: message },
    { "www-authenticate": `Bearer ${challenge.join(", ")}` });
}

/** The endpoint: a bearer token, then one stateless MCP exchange. */
async function serveMcp(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
  const token = /^Bearer +(\S+)$/i.exec(req.headers.authorization ?? "")?.[1];
  if (!token) return unauthorized(res, path, "A bearer token is required", false);

  let check: TokenCheck;
  try {
    check = await checkAgentToken(auth, token);
  } catch (err) {
    // Never a 401: the agent would throw a good sign-in away.
    console.error("[auth] could not check an agent's token", err);
    return json(res, 503, {
      error: "temporarily_unavailable", error_description: "Try again in a moment",
    }, { "retry-after": "5" });
  }
  if (!check.ok) return unauthorized(res, path, REFUSED[check.why], true);
  const mcp = serverFor(check.actor);

  // Stateless: a fresh transport per request. Simpler than session management,
  // and correct for a server whose tools are all short reads and writes.
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => { void transport.close(); void mcp.close(); });

  try {
    await mcp.connect(transport);
    await transport.handleRequest(req, res);
  } catch (err) {
    if (!res.headersSent) {
      const status = err instanceof DomainError ? err.status : 500;
      json(res, status, { error: "server_error", error_description: (err as Error).message });
    }
  }
}

/** The bare address is the endpoint. A person who opens it in a browser gets the sentence below. */
const asksForMcp = (req: IncomingMessage): boolean =>
  req.method !== "GET" || !(req.headers.accept ?? "").includes("text/html");

/** What each path is. Split out of one 95-line request handler when tracing wrapped it. */
async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

  const path = url.pathname.length > 1 ? url.pathname.replace(/\/$/, "") : url.pathname;

  if (path === METADATA) return protectedResource(res, "");
  if (path === `${METADATA}/mcp`) return protectedResource(res, "/mcp");
  if (path === "/.well-known/oauth-authorization-server") return signInServer(res);
  if (path === "/health") return json(res, 200, { ok: true });
  if (path === "/mcp") return serveMcp(req, res, "/mcp");
  if (path === "/" && asksForMcp(req)) return serveMcp(req, res, "");

  // Helpful rather than blank, the way kanninja's host answers a bare GET.
  json(res, 404, {
    success: false,
    error: {
      code: "NOT_FOUND",
      message: `No route for ${req.method} ${url.pathname}. The MCP endpoint is ${mcpUrl()}.`,
    },
  });
}

/** A request nobody can read, such as one for `//`, must not end the process. */
const safely = (req: IncomingMessage, res: ServerResponse): Promise<void> =>
  handle(req, res).catch((err: unknown) => {
    console.error("[mcp] a request failed", err);
    if (!res.headersSent) json(res, 400, { error: "invalid_request" });
    else res.end();
  });

const server = createServer(traced(safely));

server.listen(PORT, () => {
  console.log(`jotacular mcp listening on http://localhost:${PORT} (as ${mcpUrl()})`);
});
startCleanup();
