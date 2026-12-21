/** The parameters Better Auth adds when it signs a request. */
const SIGNING = ["sig", "exp", "ba_iat", "ba_pl", "ba_param"];

/** The agent's own request again, after a sign-in. "Ask them to sign in" and "to sign up"
 *  are done by then, and left in they would ask for ever. */
export function restartQuery(signed: URLSearchParams): URLSearchParams {
  const query = new URLSearchParams(signed);
  for (const name of [...SIGNING, "max_age"]) query.delete(name);
  const prompt = (query.get("prompt") ?? "").split(" ").filter((p) => p && p !== "login" && p !== "create");
  if (prompt.length > 0) query.set("prompt", prompt.join(" "));
  else query.delete("prompt");
  return query;
}

/** Why a request went nowhere. The code comes from the address, so it only picks a sentence:
 *  text from there is never shown. */
export function requestProblem(
  code: string | undefined, server: string,
): { title: string; detail: string } {
  if (code === "invalid_target") {
    return {
      title: "That address is not this server",
      detail: `This Jotacular serves ${server}. Give your assistant that address instead.`,
    };
  }
  if (code === "invalid_client" || code === "unauthorized_client") {
    return {
      title: "That application could not be verified",
      detail: "Jotacular does not know it any more. Remove Jotacular from your assistant, and add it again.",
    };
  }
  if (code === "expired") {
    return {
      title: "That request has expired",
      detail: "It waits ten minutes. Go back to your assistant and connect again.",
    };
  }
  return {
    title: "That request did not work",
    detail: "Go back to your assistant and connect again.",
  };
}
