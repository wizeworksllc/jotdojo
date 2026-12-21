/** Developer sign-in, for local work before Google is set up. */
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { z } from "zod";
import { findOrCreate } from "./people";

/** Never in production, whatever the environment says. */
export const devLoginAllowed = () =>
  process.env.ALLOW_DEV_LOGIN === "true" && process.env.NODE_ENV !== "production";

const devSignIn = createAuthEndpoint(
  "/dev/sign-in",
  { method: "POST", body: z.object({ email: z.string() }), metadata: { SERVER_ONLY: true } },
  async (ctx) => {
    const email = ctx.body.email.trim().toLowerCase();
    if (!email.includes("@")) throw new APIError("BAD_REQUEST", { message: "Not an address" });
    // A subject of its own, so it can never be a real Google identity.
    const user = await findOrCreate(ctx.context, {
      googleSub: `dev:${email}`, email, name: email.split("@")[0] ?? email,
    });
    const session = await ctx.context.internalAdapter.createSession(user.id);
    await setSessionCookie(ctx, { session, user });
    return ctx.json({ ok: true });
  },
);

const devPlugin = { id: "jotacular-dev", endpoints: { devSignIn } } satisfies BetterAuthPlugin;

/** Typed as always there, so callers can name it. In production the list is empty. */
export function devPlugins(): [typeof devPlugin] {
  if (devLoginAllowed()) return [devPlugin];
  if (process.env.ALLOW_DEV_LOGIN === "true") {
    console.error(
      "[auth] ALLOW_DEV_LOGIN is set but NODE_ENV=production, so it has been ignored. Remove it from the production environment.",
    );
  }
  return [] as unknown as [typeof devPlugin];
}
