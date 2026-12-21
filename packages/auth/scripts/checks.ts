/** Counting what failed, for the suites here. */
let failures = 0;

export const check = (label: string, ok: boolean, detail?: unknown) => {
  console.log(`${ok ? "  ok  " : "  FAIL"}  ${label}${detail !== undefined && !ok ? `\n          ${JSON.stringify(detail)}` : ""}`);
  if (!ok) failures++;
};

export const refused = (fn: () => Promise<unknown>) => fn().then(() => false, () => true);

export function finish(suite: string): never {
  console.log(failures === 0 ? `\n${suite}: all checks passed` : `\n${suite}: ${failures} FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}
