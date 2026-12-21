import { Fallback } from "@/components/Fallback";

/** A refused grant is a dead end like any other, and gets the same shell. */
export function Problem({ title, detail }: { title: string; detail: string }) {
  return (
    <Fallback title={title}>
      <p>{detail}</p>
      <p className="mt-3">Nothing was granted. You can close this page.</p>
    </Fallback>
  );
}
