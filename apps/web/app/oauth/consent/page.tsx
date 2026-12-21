import { mcpUrl, readAgentRequest } from "@jotacular/auth";
import { listSpaces } from "@jotacular/domain";
import { authServer } from "@/auth";
import { ScopeChoice, SpaceChoice } from "@/components/ConsentChoices";
import { Problem } from "@/components/ConsentProblem";
import { requestProblem } from "@/lib/agent-request";
import { requireActor } from "@/lib/session";
import { allow, deny } from "./actions";

export const dynamic = "force-dynamic";

type Params = Record<string, string | string[] | undefined>;

/** The signed query as it came. The signature does not depend on the order. */
function signedQuery(params: Params): string {
  const pairs = Object.entries(params)
    .flatMap(([name, value]) => [value ?? []].flat().map((v) => [name, v]));
  return new URLSearchParams(pairs).toString();
}

export default async function Consent({ searchParams }: { searchParams: Promise<Params> }) {
  const query = signedQuery(await searchParams);
  const actor = await requireActor();
  const [request, spaces] = await Promise.all([
    readAgentRequest(authServer(), query),
    listSpaces(actor),
  ]);
  if (!request) return <Problem {...requestProblem("expired", mcpUrl())} />;

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <h1 className="font-head text-2xl">
        {request.clientName ?? "An application"} wants access to Jotacular
      </h1>

      {/* Anything may register under any name. The address is the one fact nobody can forge:
          it is where the key goes, and it is checked. Issue 028. */}
      <p className="mt-3 text-sm opacity-70">
        It will be sent to <strong className="font-medium">{request.destination}</strong>
        {request.attested
          ? ". That address verified the name above."
          : ". Jotacular has not checked who owns that address."}
      </p>

      <form action={allow.bind(null, query)} className="mt-6">
        <ScopeChoice />
        <SpaceChoice spaces={spaces} />
        <div className="flex gap-2">
          <button type="submit" className="btn btn-primary">Allow</button>
          <button type="submit" formAction={deny.bind(null, query)} className="btn btn-ghost">
            Cancel
          </button>
        </div>
      </form>

      <p className="mt-6 text-xs jd-quiet">
        You can revoke this at any time from Account. Nothing an agent does to your
        notes is permanent.
      </p>
    </main>
  );
}
