import { Dot } from "@/src/ui/parts";
import type { Finding, RemovedFile, Severity } from "../types";

const TONE: Record<Severity, "bad" | "quiet" | "good"> = {
  critical: "bad",
  warning: "quiet",
  info: "good",
};
/** The always visible line of a <details>. */
export const summaryLine =
  "cursor-pointer text-sm underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export const SEVERITY: Record<Severity, string> = {
  critical: "Kritisch",
  warning: "Warnung",
  info: "Hinweis",
};

const place = (finding: Finding) =>
  `${finding.file}${finding.line ? `:${finding.line}` : ""}`;
const excerptLine =
  "block truncate rounded bg-muted px-2 py-1 font-mono text-xs text-muted-foreground";

/** Findings of the same kind as one entry, in the order the API sorted them (critical first). */
function grouped(findings: Finding[]): Finding[][] {
  const groups = new Map<string, Finding[]>();
  for (const finding of findings) {
    const key = `${finding.severity}|${finding.rule}|${finding.message}`;
    groups.set(key, [...(groups.get(key) ?? []), finding]);
  }
  return [...groups.values()];
}

/**
 * What the platform's check found: one entry per kind, with the first place and its line. A kind that occurs often (a
 * skill that says `npx` a hundred times) stays one line; its other places open on request.
 */
export function FindingList({ findings }: { findings: Finding[] }) {
  if (!findings.length)
    return <p className="text-sm text-muted-foreground">Keine Befunde.</p>;
  return (
    <ul className="flex flex-col gap-3 text-sm">
      {grouped(findings).map((group) => {
        const [first, ...rest] = group as [Finding, ...Finding[]];
        return (
          <li
            key={`${first.severity}:${first.rule}:${first.message}`}
            className="flex min-w-0 flex-col gap-1"
          >
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <Dot tone={TONE[first.severity]} />
              <span
                className={
                  first.severity === "critical"
                    ? "font-medium text-destructive"
                    : "font-medium"
                }
              >
                {SEVERITY[first.severity]}
              </span>
              <span>{first.message}</span>
              <span className="font-mono text-xs text-muted-foreground">
                {group.length > 1 ? `${group.length} Stellen` : place(first)}
              </span>
            </span>
            {first.excerpt ? (
              <code className={`ml-4 ${excerptLine}`}>
                {group.length > 1 ? `${place(first)}  ` : ""}
                {first.excerpt}
              </code>
            ) : null}
            {rest.length ? (
              <details className="ml-4">
                <summary
                  className={`${summaryLine} text-xs text-muted-foreground`}
                >
                  Weitere {rest.length} Stellen
                </summary>
                <ul className="mt-1 flex flex-col gap-1">
                  {rest.map((finding, index) => (
                    <li key={`${place(finding)}:${index}`}>
                      <code className={excerptLine}>
                        {place(finding)} {finding.excerpt ?? ""}
                      </code>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** What was not taken over, and why. */
export function RemovedList({ removed }: { removed: RemovedFile[] }) {
  if (!removed.length)
    return <p className="text-sm text-muted-foreground">Nichts entfernt.</p>;
  return (
    <ul className="flex flex-col gap-1 text-sm">
      {removed.map((entry, index) => (
        <li key={`${entry.path}:${index}`} className="flex flex-wrap gap-x-2">
          <span className="font-mono text-xs">{entry.path}</span>
          <span className="text-muted-foreground">{entry.reason}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * "1 Warnung an 100 Stellen, 1 Hinweis" for a summary line: kinds of findings, not lines. A skill that says `npx` a
 * hundred times has one warning, found in a hundred places.
 */
export function countLabel(findings: Finding[]): string {
  const words: Record<Severity, [string, string]> = {
    critical: ["kritischer Befund", "kritische Befunde"],
    warning: ["Warnung", "Warnungen"],
    info: ["Hinweis", "Hinweise"],
  };
  const text = (["critical", "warning", "info"] as const).flatMap(
    (severity) => {
      const kinds = grouped(
        findings.filter((finding) => finding.severity === severity),
      );
      if (!kinds.length) return [];
      const places = kinds.reduce((sum, kind) => sum + kind.length, 0);
      const [one, many] = words[severity];
      return [
        `${kinds.length} ${kinds.length === 1 ? one : many}${places > kinds.length ? ` an ${places} Stellen` : ""}`,
      ];
    },
  );
  return text.length ? text.join(", ") : "keine Befunde";
}

/** The skill's directory on GitHub at the frozen commit. */
export function sourceUrl(
  source: { owner: string; repo: string; path: string },
  commit: string,
): string {
  return `https://github.com/${source.owner}/${source.repo}/tree/${commit}${source.path ? `/${source.path}` : ""}`;
}
