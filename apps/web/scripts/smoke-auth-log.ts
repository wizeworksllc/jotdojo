/**
 * A scanner's GET /api/auth/<junk> is a 400, not an error worth logging. JD-7.
 */
import { isEmptyCallback, signInProblem } from "../lib/auth-callback";
import { logAuthError } from "../lib/auth-log";

let failures = 0;
const check = (label: string, ok: boolean) => {
  console.log(`${ok ? "  ok  " : "  FAIL"}  ${label}`);
  if (!ok) failures++;
};

const lines: string[] = [];
console.error = (...args: unknown[]) => { lines.push(args.join(" ")); };

logAuthError(Object.assign(new Error("Cannot handle action: x"), { type: "UnknownAction" }));
check("UnknownAction is dropped", lines.length === 0);

const named = new Error("nope");
named.name = "UnknownAction";
logAuthError(named);
check("...also when only the name says so", lines.length === 0);

logAuthError(Object.assign(new Error("db down"), { type: "AdapterError" }));
check("any other auth error is still logged", lines.length === 1 && lines[0]!.includes("AdapterError: db down"));

const empty = (path: string) => isEmptyCallback(new URL(path, "https://app.example"));
check("a callback with nothing in it is a scanner", empty("/api/auth/callback/google"));
check("...whatever else it carries", empty("/api/auth/callback/google?x=1"));
check("a real one goes through", !empty("/api/auth/callback/google?code=a&iss=b"));
check("...and so does a refusal from Google", !empty("/api/auth/callback/google?error=access_denied"));
check("other auth routes are left alone", !empty("/api/auth/session") && !empty("/api/auth/signin/google"));

check("no error, nothing said", signInProblem(undefined) === null);
check("any error gets plain words", !!signInProblem("Configuration") && !!signInProblem("AccessDenied"));

console.log(`\n${failures === 0 ? "all good" : `${failures} FAILED`}\n`);
process.exit(failures === 0 ? 0 : 1);
