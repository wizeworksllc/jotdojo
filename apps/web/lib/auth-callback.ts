/** Google always comes back with `code` or `error`. A callback with neither is a scanner or a
 *  stale bookmark: there is no sign-in to finish and no fault to log. */
export function isEmptyCallback(url: URL): boolean {
  if (!/^\/api\/auth\/callback\/[^/]+\/?$/.test(url.pathname)) return false;
  return !url.searchParams.has("code") && !url.searchParams.has("error");
}

/** What the sign-in page says for the `error` Better Auth sends her back with. */
export function signInProblem(error: string | undefined): string | null {
  if (!error) return null;
  if (error === "access_denied") return "Google did not let that sign-in through. You can try again.";
  return "That sign-in did not finish. Please try again.";
}
