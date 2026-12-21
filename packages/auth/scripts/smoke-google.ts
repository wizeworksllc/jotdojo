/**
 * A person's sign-in, with a pretend Google behind it. ADR-139.
 *
 * Everything here is ours: who a Google account IS in Jotacular, what is kept from it, and that
 * an email address alone never opens anybody's notes.
 */
import { eq, sql } from "drizzle-orm";
import { authAccounts, authUsers, db } from "@jotacular/db";
import { asUser, createNote, defaultSpaceId, listNotes, upsertUserFromGoogle } from "@jotacular/domain";
import { appUrl, cleanUp } from "../src/index";
import { auth } from "../testing/index";
import { check, finish } from "./checks";

type Profile = { sub: string; email: string; name: string };
let google: Profile = { sub: "", email: "", name: "" };

const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const real = globalThis.fetch;
/** Google's token endpoint. Anything else would be a call we did not mean to make. */
globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.startsWith("https://oauth2.googleapis.com/token")) return real(input, init);
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    ...google, email_verified: true, iss: "https://accounts.google.com",
    aud: process.env.AUTH_GOOGLE_ID, iat: now, exp: now + 3600, picture: "https://img.example/a.png",
  };
  return Response.json({
    access_token: "google-access", refresh_token: "google-refresh", token_type: "Bearer",
    expires_in: 3600, scope: "openid email profile", id_token: `${part({ alg: "none" })}.${part(claims)}.x`,
  });
};

const cookiesOf = (headers: Headers) =>
  headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

/** Presses "Continue with Google" and comes back. */
async function signIn(profile: Profile, answer = "code=abc") {
  google = profile;
  const { headers, response } = await auth.api.signInSocial({
    body: {
      provider: "google", callbackURL: `${appUrl()}/n/1?x=a:b`, errorCallbackURL: `${appUrl()}/signin?next=%2Fn`,
    },
    returnHeaders: true,
  });
  const to = new URL(response.url ?? "about:blank");
  const back = await auth.handler(new Request(
    `${appUrl()}/api/auth/callback/google?${answer}&state=${to.searchParams.get("state")}`,
    { headers: { cookie: cookiesOf(headers) } },
  ));
  const cookie = cookiesOf(back.headers);
  return {
    to, landed: back.headers.get("location"),
    session: await auth.api.getSession({ headers: new Headers({ cookie }) }),
  };
}

const id = `goog-${Date.now()}`;
const ada = { sub: id, email: `${id}@example.test`, name: "Ada" };

console.log("\nsomebody who was here before this server");
const before = await upsertUserFromGoogle({ googleSub: id, email: ada.email, displayName: "Ada" });
const A = asUser(before.id);
await createNote(A, await defaultSpaceId(A), "from before");
const first = await signIn(ada);
check("goes to Google, which answers to the same address as ever",
  first.to.host === "accounts.google.com"
  && first.to.searchParams.get("redirect_uri") === `${appUrl()}/api/auth/callback/google`, first.to.href);
check("lands where they were going", first.landed === `${appUrl()}/n/1?x=a:b`, first.landed);
check("is the same person", first.session?.user.id === before.id, first.session);
check("...with their notes", (await listNotes(A, await defaultSpaceId(A))).length === 1);

console.log("\nwhat is kept from Google");
const [account] = await db.select().from(authAccounts).where(eq(authAccounts.accountId, id));
check("who they are", account?.providerId === "google" && account.userId === before.id, account);
check("...and none of Google's keys",
  !account?.accessToken && !account?.refreshToken && !account?.idToken, account);

console.log("\ncoming back");
const again = await signIn({ ...ada, name: "Ada L.", email: `new-${ada.email}` });
check("a new name and address at Google is the same person", again.session?.user.id === before.id);
const [now] = await db.select().from(authUsers).where(eq(authUsers.id, before.id));
check("...and is taken over", now?.name === "Ada L." && now.email === `new-${ada.email}`, now);

console.log("\nsomebody new");
const bo = await signIn({ sub: `${id}-bo`, email: `bo-${ada.email}`, name: "Bo" });
const B = asUser(bo.session?.user.id ?? "");
check("gets an account and a space of their own",
  Boolean(await defaultSpaceId(B)) && bo.session?.user.id !== before.id);

console.log("\nnobody gets in by address alone");
const thief = await signIn({ sub: `${id}-thief`, email: `new-${ada.email}`, name: "Not Ada" });
check("another Google account with Ada's address is refused", thief.session === null, thief.session);
check("...and is told on our sign-in page",
  thief.landed?.startsWith(`${appUrl()}/signin?next=%2Fn&error=`) === true, thief.landed);
const no = await signIn(ada, "error=access_denied");
check("saying no at Google comes back to the sign-in page",
  no.session === null && no.landed?.includes("/signin?next=%2Fn&error=access_denied") === true, no.landed);

console.log("\na first sign-in that broke in the middle");
const cy = { sub: `${id}-cy`, email: `cy-${ada.email}`, name: "Cy" };
const whole = await signIn(cy);
await db.delete(authAccounts).where(eq(authAccounts.accountId, cy.sub));
await cleanUp();
check("is left alone at first, it may still be going",
  (await db.select().from(authUsers).where(eq(authUsers.googleSub, cy.sub))).length === 1);
await db.update(authUsers).set({ createdAt: sql`now() - interval '6 minutes'` })
  .where(eq(authUsers.googleSub, cy.sub));
await cleanUp();
const mended = await signIn(cy);
check("then mends itself, with the same person",
  Boolean(mended.session) && mended.session?.user.id === whole.session?.user.id, mended);

console.log("\nthe developer sign-in");
const email = `dev-${id}@example.test`;
const dev = await auth.api.devSignIn({ body: { email }, returnHeaders: true });
const session = await auth.api.getSession({ headers: new Headers({ cookie: cookiesOf(dev.headers) }) });
check("works on this computer", session?.user.email === email, session);

finish("google smoke");
