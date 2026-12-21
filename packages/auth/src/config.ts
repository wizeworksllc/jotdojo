/** The addresses of this deployment, and what an agent may be allowed. */

const bare = (url: string) => url.replace(/\/+$/, "");

/** Where people sign in. Better Auth runs under `/api/auth` here. */
export const appUrl = () => bare(process.env.APP_URL ?? "http://localhost:3400");

/** The address people give their assistant: the bare host, no path. */
export const mcpUrl = () =>
  bare(process.env.MCP_RESOURCE ?? `http://localhost:${process.env.MCP_PORT ?? 3402}`)
    .replace(/\/mcp$/, "");

/** Every spelling of that one address a client may name as `resource`. RFC 8707. */
export const mcpResources = () => [mcpUrl(), `${mcpUrl()}/`, `${mcpUrl()}/mcp`];

/** Says only "may call the MCP server". What it may DO there is on the grant. */
export const MCP_SCOPE = "jotacular:mcp";
export const OAUTH_SCOPES = [MCP_SCOPE, "offline_access"];

export const ACCESS_PREFIX = "jot_at_";
export const REFRESH_PREFIX = "jot_rt_";
/** The access token claim that names the grant behind it. */
export const GRANT_CLAIM = "jotacular_grant";

export const HOUR = 60 * 60;
export const DAY = 24 * HOUR;

export const SCOPES = ["notes:read", "notes:comment", "notes:append"] as const;
export type Scope = (typeof SCOPES)[number];

/** Writing is off by default. An agent gets edit rights only by a deliberate act. ADR-004. */
export const DEFAULT_SCOPES: readonly Scope[] = ["notes:read", "notes:comment"];

export const isScope = (value: string): value is Scope =>
  (SCOPES as readonly string[]).includes(value);
