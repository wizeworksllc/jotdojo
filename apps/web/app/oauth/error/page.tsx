import { mcpUrl } from "@jotacular/auth";
import { Problem } from "@/components/ConsentProblem";
import { requestProblem } from "@/lib/agent-request";

export const dynamic = "force-dynamic";

/** Where a request lands that has no safe address to answer to. */
export default async function OAuthError(
  { searchParams }: { searchParams: Promise<{ error?: string | string[] }> },
) {
  const { error } = await searchParams;
  return <Problem {...requestProblem([error].flat()[0], mcpUrl())} />;
}
