# @jotacular/mcp — MCP server

See [docs/05-mcp-server.md](../../docs/05-mcp-server.md) and
[docs/06-auth.md](../../docs/06-auth.md).

## One job

Streamable HTTP at `https://mcp.jotacular.com` (`/mcp` is the same endpoint): ten tools,
a thin adapter over `@jotacular/domain`.

Agents sign in at the web app, not here: Better Auth, set up in
[packages/auth](../../packages/auth). This server points at it
(`/.well-known/oauth-protected-resource`, RFC 9728) and checks every call's token and
the grant behind it. A token for another server is refused (RFC 8707): with a live
sibling, that is not hypothetical. ADR-139.

## Tool names are namespaced — ADR-016

kanninja exposes 42 tools and owns the generic names (`search`, `list_comments`,
`add_comment`). An agent doing our flow holds both servers. **Every Jotacular tool name
carries one of our nouns** — a note or a space. No bare verbs.

    search_notes  get_note  list_notes  list_spaces  list_note_comments
    view_note     changes_notes
    create_note   append_to_note  comment_on_note

Ten tools, and none of them can lose anything. There is no edit tool and no
`notes:edit` scope: an agent adds and comments, and cannot replace what a person
wrote. ADR-070.

Every tool ships `title`, `readOnlyHint` and `destructiveHint`, which is what both
app directories check mechanically. `pnpm mcp:tools` holds us to it. ADR-069.
