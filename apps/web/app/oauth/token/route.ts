/** The address of the server before ADR-139. An agent that still refreshes here must sign in
 *  again, and `invalid_grant` is how it learns that. Remove after one release. */
export async function POST(): Promise<Response> {
  return Response.json(
    { error: "invalid_grant", error_description: "Connect to Jotacular again" },
    { status: 400, headers: { "cache-control": "no-store", "access-control-allow-origin": "*" } },
  );
}
