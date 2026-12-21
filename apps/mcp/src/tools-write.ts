import { z } from "zod";
import {
  createNote, appendToNote, commentOnNote, defaultSpaceId, type Actor,
} from "@jotacular/domain";
import { asText, noteIdInput, spaceIdInput, writes, type Register } from "./tool-kit.js";

/** Writing. There is no edit tool on purpose: an agent adds and comments, and can never
 *  overwrite what a person wrote. ADR-070. Descriptions do not rank each other. ADR-069. */
export function registerWriteTools(t: Register, actor: Actor) {
  t("comment_on_note", {
    title: "Comment on a note",
    annotations: writes("Comment on a note", false),
    description:
      "Leave a comment on a Jotacular note. The note's own content is untouched -- a comment " +
      "is how something gets said about a page without changing what the person wrote. It " +
      "is attributed to this connection and sits alongside comments left by people.",
    inputSchema: {
      note_id: noteIdInput(),
      body: z.string().describe("The comment, as markdown"),
    },
  }, async ({ note_id, body }: { note_id: string; body: string }) => {
    const c = await commentOnNote(actor, note_id, body);
    return asText(`Comment added to note ${note_id} at ${c.createdAt.toISOString()}.`);
  });

  t("create_note", {
    title: "Create a note",
    annotations: writes("Create a note", false),
    description:
      "Create a new Jotacular note from markdown. Nothing existing is affected. The new note " +
      "is attributed to this connection.",
    inputSchema: {
      text: z.string().describe("The note body, as markdown"),
      space_id: spaceIdInput("Which space; omit for the default space"),
    },
  }, async ({ text, space_id }: { text: string; space_id?: string }) => {
    const spaceId = space_id ?? (await defaultSpaceId(actor));
    const note = await createNote(actor, spaceId, text);
    return asText(`Created note ${note.id}.`);
  });

  t("append_to_note", {
    title: "Append to a note",
    annotations: writes("Append to a note", false),
    description:
      "Add text to the end of a Jotacular note. Nothing already in the note is read, moved " +
      "or overwritten; the note gains a revision and the addition is attributed to this " +
      "connection.",
    inputSchema: {
      note_id: noteIdInput(),
      text: z.string().describe("What to add, as markdown"),
    },
  }, async ({ note_id, text }: { note_id: string; text: string }) => {
    const note = await appendToNote(actor, note_id, text);
    return asText(`Appended to note ${note.id}; it is now revision ${note.revision}.`);
  });
}
