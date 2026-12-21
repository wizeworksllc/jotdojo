-- Better Auth signs people in, and agents too. ADR-139.
--
-- Two hand-written things go: Auth.js's signed cookie, and our own OAuth server
-- (0005 to 0008). These tables belong to Better Auth 1.7.30 and its OAuth
-- provider, except `auth_mcp_grants`, which is ours.
--
-- NO ROW-LEVEL SECURITY HERE, on purpose. Every policy asks who the actor is,
-- and these rows are read to find that out. Nothing a person wrote is in them:
-- the spaces and notes behind a sign-in are still reached only as an actor.
-- Agents' tokens are stored as hashes, and a session cookie is signed with
-- AUTH_SECRET, so reading these rows is not enough to become somebody.
--
-- NOTHING IS COPIED FOR PEOPLE. The first sign-in finds the person by
-- `google_sub` through app_provision_user, exactly as before, and the new row
-- takes the id they already have. Everybody signs in once more.
--
-- The old oauth_* tables and functions stay for one release, for a rollback.

CREATE TABLE auth_users (
  -- The person. A sign-in is never for somebody who is not in `users`.
  id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  email_verified boolean NOT NULL DEFAULT false,
  image text,
  google_sub text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE auth_sessions (
  id text PRIMARY KEY,
  token text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  ip_address text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_sessions_user_id_idx ON auth_sessions (user_id);

CREATE TABLE auth_accounts (
  id text PRIMARY KEY,
  account_id text NOT NULL,
  provider_id text NOT NULL,
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  access_token text,
  refresh_token text,
  id_token text,
  access_token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  scope text,
  password text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_id, account_id)
);
CREATE INDEX auth_accounts_user_id_idx ON auth_accounts (user_id);

CREATE TABLE auth_verifications (
  id text PRIMARY KEY,
  identifier text NOT NULL,
  value text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_verifications_identifier_idx ON auth_verifications (identifier);

-- ------------------------------------------------- Better Auth OAuth provider --

CREATE TABLE auth_oauth_access_tokens (
  id text PRIMARY KEY NOT NULL,
  token text NOT NULL,
  client_id text NOT NULL,
  session_id text,
  user_id uuid,
  reference_id text,
  authorization_code_id text,
  resources text[],
  requested_user_info_claims text[],
  refresh_id text,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL,
  revoked timestamptz,
  confirmation jsonb,
  scopes text[] NOT NULL,
  UNIQUE (token)
);

CREATE TABLE auth_oauth_client_assertions (
  id text PRIMARY KEY NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE TABLE auth_oauth_client_resources (
  id text PRIMARY KEY NOT NULL,
  client_id text NOT NULL,
  resource_id text NOT NULL,
  metadata jsonb,
  created_at timestamptz
);

CREATE TABLE auth_oauth_clients (
  id text PRIMARY KEY NOT NULL,
  client_id text NOT NULL,
  client_secret text,
  client_discovery_id text,
  disabled boolean,
  skip_consent boolean,
  enable_end_session boolean,
  subject_type text,
  scopes text[],
  client_credentials_scopes text[],
  user_id uuid,
  created_at timestamptz,
  updated_at timestamptz,
  name text,
  uri text,
  icon text,
  contacts text[],
  tos text,
  policy text,
  software_id text,
  software_version text,
  software_statement text,
  redirect_uris text[] NOT NULL,
  post_logout_redirect_uris text[],
  backchannel_logout_uri text,
  backchannel_logout_session_required boolean,
  token_endpoint_auth_method text,
  application_type text,
  jwks text,
  jwks_uri text,
  grant_types text[],
  response_types text[],
  require_pkce boolean,
  dpop_bound_access_tokens boolean,
  reference_id text,
  metadata jsonb,
  last_grant_at timestamptz,
  UNIQUE (client_id)
);

CREATE TABLE auth_oauth_consents (
  id text PRIMARY KEY NOT NULL,
  client_id text NOT NULL,
  user_id uuid,
  reference_id text,
  resources text[],
  requested_user_info_claims text[],
  scopes text[] NOT NULL,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE auth_oauth_refresh_tokens (
  id text PRIMARY KEY NOT NULL,
  token text NOT NULL,
  client_id text NOT NULL,
  session_id text,
  user_id uuid NOT NULL,
  reference_id text,
  authorization_code_id text,
  resources text[],
  requested_user_info_claims text[],
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL,
  revoked timestamptz,
  rotated_at timestamptz,
  rotation_replay_response text,
  rotation_replay_expires_at timestamptz,
  auth_time timestamptz,
  confirmation jsonb,
  scopes text[] NOT NULL,
  UNIQUE (token)
);

CREATE TABLE auth_oauth_resources (
  id text PRIMARY KEY NOT NULL,
  identifier text NOT NULL,
  name text NOT NULL,
  access_token_ttl integer,
  refresh_token_ttl integer,
  signing_algorithm text,
  signing_key_id text,
  allowed_scopes text[],
  custom_claims jsonb,
  dpop_bound_access_tokens_required boolean,
  disabled boolean,
  created_at timestamptz,
  updated_at timestamptz,
  policy_version integer,
  metadata jsonb,
  UNIQUE (identifier)
);

ALTER TABLE auth_oauth_access_tokens
  ADD FOREIGN KEY (client_id) REFERENCES auth_oauth_clients(client_id) ON DELETE cascade;
ALTER TABLE auth_oauth_access_tokens
  ADD FOREIGN KEY (session_id) REFERENCES auth_sessions(id) ON DELETE set null;
ALTER TABLE auth_oauth_access_tokens
  ADD FOREIGN KEY (user_id) REFERENCES auth_users(id) ON DELETE cascade;
ALTER TABLE auth_oauth_access_tokens
  ADD FOREIGN KEY (refresh_id) REFERENCES auth_oauth_refresh_tokens(id) ON DELETE cascade;
ALTER TABLE auth_oauth_client_resources
  ADD FOREIGN KEY (client_id) REFERENCES auth_oauth_clients(client_id) ON DELETE cascade;
ALTER TABLE auth_oauth_client_resources
  ADD FOREIGN KEY (resource_id) REFERENCES auth_oauth_resources(identifier) ON DELETE cascade;
ALTER TABLE auth_oauth_clients
  ADD FOREIGN KEY (user_id) REFERENCES auth_users(id) ON DELETE cascade;
ALTER TABLE auth_oauth_consents
  ADD FOREIGN KEY (client_id) REFERENCES auth_oauth_clients(client_id) ON DELETE cascade;
ALTER TABLE auth_oauth_consents
  ADD FOREIGN KEY (user_id) REFERENCES auth_users(id) ON DELETE cascade;
ALTER TABLE auth_oauth_refresh_tokens
  ADD FOREIGN KEY (client_id) REFERENCES auth_oauth_clients(client_id) ON DELETE cascade;
ALTER TABLE auth_oauth_refresh_tokens
  ADD FOREIGN KEY (session_id) REFERENCES auth_sessions(id) ON DELETE set null;
ALTER TABLE auth_oauth_refresh_tokens
  ADD FOREIGN KEY (user_id) REFERENCES auth_users(id) ON DELETE cascade;
CREATE INDEX auth_oauth_access_tokens_client_id_idx ON auth_oauth_access_tokens (client_id);
CREATE INDEX auth_oauth_access_tokens_session_id_idx ON auth_oauth_access_tokens (session_id);
CREATE INDEX auth_oauth_access_tokens_user_id_idx ON auth_oauth_access_tokens (user_id);
CREATE INDEX auth_oauth_access_tokens_reference_id_idx ON auth_oauth_access_tokens (reference_id);
CREATE INDEX auth_oauth_access_tokens_code_id_idx ON auth_oauth_access_tokens (authorization_code_id);
CREATE INDEX auth_oauth_access_tokens_refresh_id_idx ON auth_oauth_access_tokens (refresh_id);
CREATE INDEX auth_oauth_client_resources_client_id_idx ON auth_oauth_client_resources (client_id);
CREATE INDEX auth_oauth_client_resources_resource_id_idx ON auth_oauth_client_resources (resource_id);
CREATE INDEX auth_oauth_clients_user_id_idx ON auth_oauth_clients (user_id);
CREATE INDEX auth_oauth_consents_client_id_idx ON auth_oauth_consents (client_id);
CREATE INDEX auth_oauth_consents_user_id_idx ON auth_oauth_consents (user_id);
CREATE INDEX auth_oauth_consents_reference_id_idx ON auth_oauth_consents (reference_id);
CREATE INDEX auth_oauth_refresh_tokens_client_id_idx ON auth_oauth_refresh_tokens (client_id);
CREATE INDEX auth_oauth_refresh_tokens_session_id_idx ON auth_oauth_refresh_tokens (session_id);
CREATE INDEX auth_oauth_refresh_tokens_user_id_idx ON auth_oauth_refresh_tokens (user_id);
CREATE INDEX auth_oauth_refresh_tokens_reference_id_idx ON auth_oauth_refresh_tokens (reference_id);
CREATE INDEX auth_oauth_refresh_tokens_code_id_idx ON auth_oauth_refresh_tokens (authorization_code_id);

-- ----------------------------------------------------------------------- ours --

-- What one person let one agent do. THIS is the permission: the OAuth scope only
-- says "may call the MCP server". Consents and tokens point here by
-- `reference_id`, and every call reads the row again.
CREATE TABLE auth_mcp_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  client_id text NOT NULL REFERENCES auth_oauth_clients(client_id) ON DELETE CASCADE,
  -- The browser session that approved it. No foreign key: a grant outlives a sign-out.
  session_id text NOT NULL,
  -- The attribution every comment and revision points at. It outlives the grant.
  mcp_client_id uuid NOT NULL REFERENCES mcp_clients(id) ON DELETE CASCADE,
  scopes text[] NOT NULL,
  space_ids uuid[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);
CREATE INDEX auth_mcp_grants_user_id_idx ON auth_mcp_grants (user_id);
CREATE INDEX auth_mcp_grants_client_id_idx ON auth_mcp_grants (client_id);
CREATE INDEX auth_mcp_grants_session_id_idx ON auth_mcp_grants (session_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON
  auth_users, auth_sessions, auth_accounts, auth_verifications,
  auth_oauth_clients, auth_oauth_resources, auth_oauth_client_resources,
  auth_oauth_refresh_tokens, auth_oauth_access_tokens, auth_oauth_consents,
  auth_oauth_client_assertions, auth_mcp_grants
TO jotacular_app;

-- An agent that is connected today keeps its client id, so it can ask again
-- without being removed and added. Its tokens cannot move: each person approves
-- it once more. A client that is its own https address is simply fetched again.
INSERT INTO auth_oauth_clients (id, client_id, name, redirect_uris, scopes,
  token_endpoint_auth_method, grant_types, response_types, require_pkce, disabled,
  created_at, updated_at, last_grant_at)
SELECT c.id::text, c.client_id, c.client_name, c.redirect_uris,
  ARRAY['jotacular:mcp', 'offline_access'], 'none',
  ARRAY['authorization_code', 'refresh_token'], ARRAY['code'], true, false,
  now(), now(), now()
FROM oauth_clients c
WHERE c.client_id NOT LIKE 'https://%'
  AND cardinality(c.redirect_uris) > 0
  AND EXISTS (SELECT 1 FROM oauth_tokens t WHERE t.client_id = c.client_id
    AND t.kind = 'refresh' AND t.revoked_at IS NULL AND t.expires_at > now())
  AND NOT EXISTS (SELECT 1 FROM unnest(c.redirect_uris) u
    WHERE u !~ '^(https://|http://(localhost|127\.0\.0\.1|\[::1\])[:/])'
      AND (u !~ '^[a-z][a-z0-9+.-]*://' OR u ~ '^(http|file|data|javascript|vbscript|blob):'));
