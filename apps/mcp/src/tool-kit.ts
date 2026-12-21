import { z } from "zod";

export type Register = (
  name: string,
  config: unknown,
  handler: (args: never) => Promise<unknown>,
) => void;

export type Registrar = { registerTool: Register };

/** Every tool answers in text. `view_note` is the one exception; see view.ts. */
export const asText = (value: unknown) => ({
  content: [{
    type: "text" as const,
    text: typeof value === "string" ? value : JSON.stringify(value, null, 2),
  }],
});

/** Ids are checked here, so a made-up one is an answer an agent can act on, not a database error. */
const id = (what: string, from: string) =>
  z.string().uuid(`Not a ${what} id. Take it from ${from}, exactly as given.`);
export const noteIdInput = () =>
  id("note", "search_notes or list_notes").describe("The note id, from search_notes or list_notes");
export const spaceIdInput = (hint: string) => id("space", "list_spaces").optional().describe(hint);

/** Annotations are how a client decides what may run unasked. ADR-069. Both directories
 *  reject a tool without them, so they are declared here once. */
export const reads = (title: string) => ({
  title,
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
});

/** `destroys` is true only for a write that can lose something a person wrote. Adding a
 *  comment, a note or a paragraph cannot. */
export const writes = (title: string, destroys: boolean) => ({
  title,
  readOnlyHint: false,
  destructiveHint: destroys,
  idempotentHint: false,
  openWorldHint: false,
});
