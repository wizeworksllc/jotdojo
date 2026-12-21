import { DEFAULT_SCOPES, SCOPES, type Scope } from "@jotacular/auth";
import type { SpaceSummary } from "@jotacular/domain";

/** Plain verbs, never scope strings. docs/11-copy-and-tone.md. */
const SCOPE_LABELS: Record<Scope, string> = {
  "notes:read": "read your notes",
  "notes:comment": "leave comments",
  "notes:append": "add new notes and add to existing ones",
};

/** Writing arrives unticked: "an agent gets edit rights only by a deliberate act", and a
 *  ticked box is not one. ADR-004, issue 036. */
export function ScopeChoice() {
  return (
    <fieldset className="mb-6">
      <legend className="mb-2 text-sm jd-quiet">It will be able to</legend>
      <ul className="space-y-2">
        {SCOPES.map((scope) => (
          <li key={scope} className="flex items-start gap-2">
            <input
              type="checkbox"
              name="scope"
              value={scope}
              id={`scope-${scope}`}
              defaultChecked={DEFAULT_SCOPES.includes(scope)}
              className="checkbox mt-0.5"
            />
            <label htmlFor={`scope-${scope}`}>{SCOPE_LABELS[scope]}</label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

/** A shared space is never ticked for her: it is somebody else's data, and granting it should
 *  be a conscious act. */
export function SpaceChoice({ spaces }: { spaces: SpaceSummary[] }) {
  const personal = spaces.find((s) => s.kind === "personal");
  return (
    <fieldset className="mb-6">
      <legend className="mb-2 text-sm jd-quiet">In these spaces</legend>
      <ul className="space-y-2">
        {spaces.map((space) => (
          <li key={space.id} className="flex items-center gap-2">
            <input
              type="checkbox"
              name="space"
              value={space.id}
              id={`space-${space.id}`}
              defaultChecked={space.id === personal?.id}
              className="checkbox"
            />
            <label htmlFor={`space-${space.id}`}>
              {space.name}
              {space.kind !== "personal" && (
                <span className="ml-2 text-xs jd-quiet">shared</span>
              )}
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
