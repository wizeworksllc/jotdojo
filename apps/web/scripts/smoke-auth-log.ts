/**
 * What a sign-in says when it goes wrong, and an agent's request that starts again. JD-7.
 */
import { isEmptyCallback, signInProblem } from "../lib/auth-callback";
import { requestProblem, restartQuery } from "../lib/agent-request";

let failures = 0;
const check = (label: string, ok: boolean) => {
  console.log(`${ok ? "  ok  " : "  FAIL"}  ${label}`);
  if (!ok) failures++;
};

const empty = (path: string) => isEmptyCallback(new URL(path, "https://app.example"));
check("a callback with nothing in it is a scanner", empty("/api/auth/callback/google"));
check("...whatever else it carries", empty("/api/auth/callback/google?x=1"));
check("a real one goes through", !empty("/api/auth/callback/google?code=a&iss=b"));
check("...and so does a refusal from Google", !empty("/api/auth/callback/google?error=access_denied"));
check("other auth routes are left alone", !empty("/api/auth/session") && !empty("/api/auth/signin/google"));

check("no error, nothing said", signInProblem(undefined) === null);
check("any error gets plain words", !!signInProblem("state_mismatch") && !!signInProblem("access_denied"));

const again = restartQuery(new URLSearchParams(
  "client_id=a&prompt=login+consent&max_age=0&state=s%2Bt&resource=r1&resource=r2&sig=x&exp=1&ba_iat=2&ba_pl=3&ba_param=4",
)).toString();
check("a request starts again without its signature, and without asking for a sign-in",
  again === "client_id=a&prompt=consent&state=s%2Bt&resource=r1&resource=r2");
check("...and with no prompt left, sends none", !restartQuery(new URLSearchParams("prompt=login+create")).has("prompt"));

const strange = requestProblem("<b>pay here</b>", "https://mcp.example");
check("text from the address is never shown", !JSON.stringify(strange).includes("pay here"));
check("a wrong server names the right one",
  requestProblem("invalid_target", "https://mcp.example").detail
    === "This Jotacular serves https://mcp.example. Give your assistant that address instead.");

console.log(`\n${failures === 0 ? "all good" : `${failures} FAILED`}\n`);
process.exit(failures === 0 ? 0 : 1);
