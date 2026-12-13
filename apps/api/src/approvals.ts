/**
 * What Ugur sees on an approval card. Pure, so the agent loop and the API share one wording.
 * Paths that control deployment, auth or secrets are marked as security relevant.
 */
export type ApprovalRisk = "security" | "release" | null;

export interface ApprovalDescription {
  summary: string;
  risk: ApprovalRisk;
  /** Shown in red on the card. */
  warnings: string[];
  /** No wording of its own for this tool: the summary is the raw arguments, and the caller may know better words. */
  generic?: boolean;
}

/** Keys in order at every depth, so the same arguments always give the same text. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical((value as Record<string, unknown>)[key])]));
  return value;
}

/**
 * The fingerprint of what an approval allows (hardening plan, H3): the action, its arguments, the project and the
 * repository. Taken when the card is made and checked before the action runs, so a yes holds for exactly what the
 * card showed and for nothing that was changed afterwards.
 */
export async function approvalHash(action: string, details: { args?: unknown; projectId?: unknown; repo?: unknown }): Promise<string> {
  const text = JSON.stringify(canonical({ action, args: details.args ?? {}, projectId: details.projectId ?? "", repo: details.repo ?? "" }));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Approvals expire after a day; the agent then has to propose again. */
export const APPROVAL_TTL_SECONDS = 24 * 60 * 60;

export const PROTECTED_PATHS: { pattern: RegExp; label: string; reason: string }[] = [
  { pattern: /^\.github\/workflows\//, label: ".github/workflows/**", reason: "CI/Deploy-Workflow" },
  { pattern: /^apps\/api\/wrangler\.jsonc$/, label: "apps/api/wrangler.jsonc", reason: "API-Konfiguration (Bindings, Domains)" },
  { pattern: /^apps\/api\/src\/auth\.ts$/, label: "apps/api/src/auth.ts", reason: "Anmeldung der API" },
  { pattern: /^apps\/api\/src\/approvals\.ts$/, label: "apps/api/src/approvals.ts", reason: "Regeln für Freigaben" },
  { pattern: /^tooling\/cli\/src\/secrets-manifest\.ts$/, label: "tooling/cli/src/secrets-manifest.ts", reason: "Secret-Manifest" },
];

interface FileArg {
  path?: unknown;
  delete?: unknown;
  content?: unknown;
  edits?: unknown;
}

/** The new text of a file's change: its whole content, or what its partial changes put in. */
const newText = (file: FileArg): string | null =>
  typeof file.content === "string" ? file.content : Array.isArray(file.edits) ? (file.edits as { new?: unknown }[]).map((edit) => (typeof edit?.new === "string" ? edit.new : "")).join("\n") : null;

export function protectedReasons(paths: string[]): string[] {
  const reasons: string[] = [];
  for (const path of paths) {
    const hit = PROTECTED_PATHS.find((entry) => entry.pattern.test(path.replace(/^\/+/, "")));
    if (hit) reasons.push(`${path}: ${hit.reason}`);
  }
  return reasons;
}

/** Where a pull request lands depends on the project (tools/github.ts pullBase); the card must say the same. */
export interface PullTarget {
  writeMode?: "pr-only" | "dev-first";
  defaultBranch?: string;
}

export function describeApproval(tool: string, args: Record<string, unknown>, target: PullTarget = {}): ApprovalDescription {
  if (tool === "repo_commit_files") {
    const files = (Array.isArray(args.files) ? args.files : []) as FileArg[];
    const paths = files.map((file) => (typeof file.path === "string" ? file.path : "?"));
    const branch = typeof args.branch === "string" && args.branch ? args.branch : "?";
    // How much it is, counted by the platform: a card for two lines reads differently from one for two thousand.
    const lines = files.reduce((sum, file) => sum + (newText(file) === null ? 0 : (newText(file)!.match(/\n/g)?.length ?? 0) + 1), 0);
    const size = `${files.length} ${files.length === 1 ? "Datei" : "Dateien"}${lines ? `, ${lines} ${lines === 1 ? "Zeile" : "Zeilen"}` : ""}`;
    const list = files
      .map((file, index) => `${file.delete === true ? "löschen" : typeof file.content !== "string" && Array.isArray(file.edits) ? "ändern" : "schreiben"} ${paths[index]}`)
      .join(", ");
    const warnings = protectedReasons(paths).map((reason) => `Sicherheitsrelevant – ${reason}`);
    if (!branch.startsWith("agent/")) warnings.push(`Agenten committen nur auf agent/…; ein Commit auf ${branch} wird abgelehnt.`);
    return {
      summary: `Commit auf ${branch}: „${String(args.message ?? "")}“ – ${list ? `${size}: ${list}` : "keine Dateien"}`,
      risk: protectedReasons(paths).length ? "security" : null,
      warnings,
    };
  }
  if (tool === "repo_open_pull_request") {
    const branch = String(args.branch ?? "?");
    const defaultBranch = target.defaultBranch || "main";
    if (target.writeMode === "pr-only") {
      return {
        summary: `Pull Request ${branch} → ${defaultBranch}: „${String(args.title ?? "")}“`,
        risk: null,
        warnings: [`Ziel ist der Standardbranch ${defaultBranch}; erst dein Merge übernimmt die Änderung.`],
      };
    }
    const release = branch === "dev";
    return {
      summary: `Pull Request ${branch} → ${release ? defaultBranch : "dev"}: „${String(args.title ?? "")}“`,
      risk: release ? "release" : null,
      warnings: release ? ["Release-PR: sein Merge liefert in Produktion aus."] : [],
    };
  }
  if (tool === "project_register") {
    return {
      summary: `Projekt registrieren: ${String(args.repo ?? "?")}`,
      risk: "security",
      warnings: ["Agenten dürfen dort danach Branches agent/… und Pull Requests anlegen (jeder Commit bleibt freigabepflichtig). Lesen ging schon vorher."],
    };
  }
  if (tool === "repo_create") {
    const isPublic = args.private === false;
    return {
      summary: `Repository anlegen: ${String(args.name ?? "?")} (${isPublic ? "öffentlich" : "privat"}) und als Projekt registrieren`,
      risk: "security",
      warnings: [
        isPublic ? "ÖFFENTLICH: Jeder im Internet kann den Inhalt sehen." : "Privat, auf deinem Konto.",
        "Das Anlegen lässt sich nur auf GitHub wieder rückgängig machen (Löschen).",
      ],
    };
  }
  if (tool === "preview_deploy") {
    const target = typeof args.pullRequest === "number" ? `Pull Request #${args.pullRequest}` : `Branch ${String(args.branch ?? "?")}`;
    return {
      summary: `Preview anlegen für ${target}: bauen und als Version des Preview-Workers hochladen`,
      risk: null,
      warnings: ["Die Preview-URL ist öffentlich erreichbar (workers.dev), auch bei privaten Repositories.", "Kostet einen Workstation-Lauf (Container, wenige Minuten)."],
    };
  }
  const text = JSON.stringify(args);
  return { summary: `${tool}: ${text.length > 400 ? `${text.slice(0, 400)}…` : text}`, risk: null, warnings: [], generic: true };
}
