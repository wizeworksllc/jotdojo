/** The consent page's three questions: who is asking, yes, and no. */
import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { asUser, Forbidden, listSpaces } from "@jotacular/domain";
import type { Auth } from "./auth";
import { isScope } from "./config";
import { saveChoice } from "./grants";

export type AgentRequest = {
  clientId: string;
  /** Whatever the client called itself. Anybody can type any name. Issue 028. */
  clientName: string | null;
  /** Where the browser goes with the answer. This part is checked. */
  destination: string;
  /** The client is its own https address, so that address vouches for the name. */
  attested: boolean;
};

/** The host somebody is really granting to. A path is where a phisher hides `?next=`. */
function hostOf(redirectUri: string): string {
  if (!URL.canParse(redirectUri)) return redirectUri;
  const url = new URL(redirectUri);
  return url.host || url.protocol.slice(0, -1);
}

/** The request behind a signed query, or null when it is forged, changed or too old. */
export async function readAgentRequest(auth: Auth, query: string): Promise<AgentRequest | null> {
  const context = await auth.$context;
  if (query.length > 16_384 || !(await verifyOAuthQueryParams(query, context.secret))) return null;
  const params = new URLSearchParams(query);
  const client = await context.adapter.findOne<{
    clientId: string; name?: string | null; disabled?: boolean | null;
  }>({ model: "oauthClient", where: [{ field: "clientId", value: params.get("client_id") ?? "" }] });
  if (!client || client.disabled) return null;
  return {
    clientId: client.clientId,
    clientName: client.name ?? null,
    destination: hostOf(params.get("redirect_uri") ?? ""),
    attested: client.clientId.startsWith("https://"),
  };
}

type Answer = { headers: Headers; query: string };

async function consent(auth: Auth, { headers, query }: Answer, accept: boolean): Promise<string> {
  const { url } = await auth.api.oauth2Consent({
    headers, body: { accept, oauth_query: query },
  });
  return url;
}

/** "No". Answers where the browser goes back to. */
export const denyAgent = (auth: Auth, answer: Answer) => consent(auth, answer, false);

/** "Yes, this, in these spaces." You can only grant what you have, and the form's list comes
 *  from the browser, so each space is checked here: no policy sees inside that column. */
export async function allowAgent(
  auth: Auth, answer: Answer & { scopes: string[]; spaceIds: string[] },
): Promise<string> {
  const session = await auth.api.getSession({ headers: answer.headers });
  const request = await readAgentRequest(auth, answer.query);
  if (!session || !request) throw new Forbidden("That request has expired. Connect again.");
  const scopes = answer.scopes.filter(isScope);
  if (scopes.length === 0 || answer.spaceIds.length === 0) return denyAgent(auth, answer);

  const mine = new Set((await listSpaces(asUser(session.user.id))).map((s) => s.id));
  if (!answer.spaceIds.every((id) => mine.has(id))) {
    throw new Forbidden("You are not a member of one of those spaces");
  }
  await saveChoice({
    userId: session.user.id, sessionId: session.session.id, clientId: request.clientId,
    scopes: [...new Set(scopes)], spaceIds: [...new Set(answer.spaceIds)],
  });
  return consent(auth, answer, true);
}
