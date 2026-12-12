import { z } from "zod";
import type { SqlPort } from "../platform/ports.ts";

/**
 * The validation contract of a ticket (hardening plan H5, after the "validation contract" of Factory's missions): a
 * short, finite list of statements that can be proven, written by the planner before anyone builds. Acceptance
 * criteria in prose stay; a claim adds what a criterion leaves open: in which situation, what holds, and which proof
 * shows it. The developer builds towards them, and QA answers each one with its proof (H5b).
 */
export const EVIDENCE = ["test", "command", "response", "code"] as const;
export type Evidence = (typeof EVIDENCE)[number];

/** How the kinds of proof read for people and for the model. */
export const EVIDENCE_LABEL: Record<Evidence, string> = {
  test: "Test",
  command: "Befehl",
  response: "Antwort",
  code: "Stelle im Code",
};

export const CLAIM_STATES = ["open", "passed", "failed", "unverifiable"] as const;
export type ClaimState = (typeof CLAIM_STATES)[number];

/** A ticket carries at least one claim and at most this many: more is a second ticket. */
export const CLAIMS_MAX = 7;

const line = (max: number) => z.string().trim().min(3).max(max);

/** A claim as the planner writes it. The platform numbers them (A1, A2, …) in the order given. */
export const CLAIM_INPUT = z.object({
  when: line(240).describe("WENN: Situation"),
  then: line(240).describe("DANN: was gilt"),
  evidence: z.enum(EVIDENCE).describe("Beleg-Art"),
  with: line(240).describe("Test, Befehl, Adresse oder Datei"),
});
export type ClaimInput = z.output<typeof CLAIM_INPUT>;

export interface Claim {
  key: string;
  when: string;
  then: string;
  evidence: Evidence;
  with: string;
  state: ClaimState;
  /** What QA found; null while the claim is open. */
  proof: string | null;
  checkedAt: number | null;
  /** How often QA found it not met (H5c); it stays when a later round shows the claim. */
  failures: number;
}

interface ClaimRow {
  task_id: string;
  key: string;
  given: string;
  expect: string;
  evidence: string;
  evidence_with: string;
  state: string;
  proof: string | null;
  checked_at: number | null;
  failures: number | null;
}

const COLUMNS = "task_id, key, given, expect, evidence, evidence_with, state, proof, checked_at, failures";

function asClaim(row: ClaimRow): Claim {
  return {
    key: row.key,
    when: row.given,
    then: row.expect,
    evidence: (EVIDENCE as readonly string[]).includes(row.evidence) ? (row.evidence as Evidence) : "code",
    with: row.evidence_with,
    state: (CLAIM_STATES as readonly string[]).includes(row.state) ? (row.state as ClaimState) : "open",
    proof: row.proof,
    checkedAt: row.checked_at,
    failures: Number(row.failures ?? 0),
  };
}

/**
 * Writes the claims of a ticket, replacing what it had: a contract is written whole. Statements for one batch, so the
 * caller can file them with the ticket.
 */
export function claimStatements(db: SqlPort, tenantId: string, taskId: string, claims: readonly ClaimInput[]) {
  return [
    db.prepare("DELETE FROM task_claims WHERE tenant_id = ? AND task_id = ?").bind(tenantId, taskId),
    ...claims.slice(0, CLAIMS_MAX).map((claim, index) =>
      db.prepare("INSERT INTO task_claims (tenant_id, task_id, key, given, expect, evidence, evidence_with, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(tenantId, taskId, `A${index + 1}`, claim.when, claim.then, claim.evidence, claim.with, index),
    ),
  ];
}

export async function saveClaims(db: SqlPort, tenantId: string, taskId: string, claims: readonly ClaimInput[]): Promise<void> {
  await db.batch(claimStatements(db, tenantId, taskId, claims));
}

/** The claims of one ticket, in the planner's order. */
export async function claimsOf(db: SqlPort, tenantId: string, taskId: string): Promise<Claim[]> {
  const { results } = await db.prepare(`SELECT ${COLUMNS} FROM task_claims WHERE tenant_id = ? AND task_id = ? ORDER BY position`).bind(tenantId, taskId).all<ClaimRow>();
  return results.map(asClaim);
}

/** The claims of every ticket of a project (or of the tenant), by ticket: one query for a whole board. */
export async function claimsByTask(db: SqlPort, tenantId: string, projectId?: string | null): Promise<Map<string, Claim[]>> {
  const { results } = projectId
    ? await db.prepare(`SELECT c.task_id, c.key, c.given, c.expect, c.evidence, c.evidence_with, c.state, c.proof, c.checked_at, c.failures FROM task_claims c JOIN tasks t ON t.tenant_id = c.tenant_id AND t.id = c.task_id WHERE c.tenant_id = ? AND t.project_id = ? ORDER BY c.task_id, c.position`).bind(tenantId, projectId).all<ClaimRow>()
    : await db.prepare(`SELECT ${COLUMNS} FROM task_claims WHERE tenant_id = ? ORDER BY task_id, position`).bind(tenantId).all<ClaimRow>();
  const byTask = new Map<string, Claim[]>();
  for (const row of results) byTask.set(row.task_id, [...(byTask.get(row.task_id) ?? []), asClaim(row)]);
  return byTask;
}

/** What QA says about one claim (H5b). */
export interface ClaimAnswer {
  key: string;
  state: Exclude<ClaimState, "open">;
  proof: string;
}

const PROOF_MAX = 600;

/** Reads the `claims` field of a QA result. Anything that is not a clear answer is dropped, so its claim stays open. */
export function readAnswers(value: unknown): ClaimAnswer[] {
  if (!Array.isArray(value)) return [];
  const answers: ClaimAnswer[] = [];
  for (const entry of value.slice(0, 20)) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const key = typeof record.key === "string" ? record.key.trim().toUpperCase() : "";
    const state = record.state;
    if (!/^A\d{1,2}$/.test(key) || (state !== "passed" && state !== "failed" && state !== "unverifiable")) continue;
    answers.push({ key, state, proof: typeof record.proof === "string" ? record.proof.trim().slice(0, PROOF_MAX) : "" });
  }
  return answers;
}

export interface JudgedClaim {
  key: string;
  state: ClaimState;
  proof: string | null;
}

export interface ClaimsJudgement {
  /** Every claim of the contract with its state after this review. */
  claims: JudgedClaim[];
  failed: JudgedClaim[];
  /** Open or not provable: neither shown nor refuted. */
  unproven: JudgedClaim[];
}

/**
 * Holds QA's answers against the contract. A claim QA did not answer is open again, also when an earlier review had
 * passed it: that proof was of another commit. "passed" without a proof is no answer.
 */
export function judgeClaims(contract: readonly Pick<Claim, "key">[], answers: readonly ClaimAnswer[]): ClaimsJudgement {
  const byKey = new Map(answers.map((answer) => [answer.key, answer]));
  const claims = contract.map(({ key }): JudgedClaim => {
    const answer = byKey.get(key);
    if (!answer || (answer.state === "passed" && !answer.proof)) return { key, state: "open", proof: null };
    return { key, state: answer.state, proof: answer.proof || null };
  });
  return {
    claims,
    failed: claims.filter((claim) => claim.state === "failed"),
    unproven: claims.filter((claim) => claim.state === "open" || claim.state === "unverifiable"),
  };
}

const STATE_LABEL: Record<ClaimState, string> = { open: "offen", passed: "belegt", failed: "nicht erfüllt", unverifiable: "nicht prüfbar" };

/** "A2 (offen), A3 (nicht prüfbar)": the claims by key with their state. */
export function claimNames(claims: readonly Pick<JudgedClaim, "key" | "state">[]): string {
  return claims.map((claim) => `${claim.key} (${STATE_LABEL[claim.state]})`).join(", ");
}

/**
 * Writes a review's judgement to the claims. Only while that review is still running, so a result that arrives twice
 * changes nothing; the caller puts these before the statement that completes the review.
 */
export function judgementStatements(db: SqlPort, tenantId: string, taskId: string, reviewId: string, judged: readonly JudgedClaim[]) {
  return judged.map((claim) =>
    db.prepare(
      `UPDATE task_claims SET state = ?, proof = ?, checked_at = CASE WHEN ? = 'open' THEN NULL ELSE unixepoch() END,
              failures = failures + CASE WHEN ? = 'failed' THEN 1 ELSE 0 END
        WHERE tenant_id = ? AND task_id = ? AND key = ?
          AND EXISTS (SELECT 1 FROM task_reviews WHERE tenant_id = ? AND id = ? AND status = 'running')`,
    ).bind(claim.state, claim.proof, claim.state, claim.state, tenantId, taskId, claim.key, tenantId, reviewId),
  );
}

/** Why a ticket with a contract is not merged by the platform: the claims that are not shown, by name. Null when all are. */
export function claimsGap(claims: readonly Pick<Claim, "key" | "state">[]): string | null {
  const missing = claims.filter((claim) => claim.state !== "passed");
  if (!missing.length) return null;
  return `${missing.length === 1 ? "Eine Prüfaussage ist" : `${missing.length} Prüfaussagen sind`} nicht belegt: ${claimNames(missing)}.`;
}

/** What QA is told about a contract: answer each claim, and what each answer needs. "" without a contract. */
export function claimsReviewRule(claims: readonly Claim[]): string {
  if (!claims.length) return "";
  return [
    `Beantworte jede Prüfaussage (${claims.map((claim) => claim.key).join(", ")}) einzeln im Feld "claims" deines JSON: {"key":"A1","state":"passed|failed|unverifiable","proof":"…"}.`,
    "- passed: Du hast den verlangten Beleg selbst gesehen. proof nennt ihn nachprüfbar: Name des Tests und der Lauf (code_verify oder CI auf dem Head-Commit), die Ausgabe, oder Datei und Zeile im Diff. Ohne proof zählt die Aussage als offen.",
    "- failed: Der Beleg zeigt das Gegenteil oder fehlt im Diff, obwohl der Entwickler ihn liefern kann. proof sagt, was fehlt.",
    "- unverifiable: Mit deinen Werkzeugen lässt sich der Beleg nicht erbringen. proof sagt, warum.",
    "verdict 'pass' nur, wenn jede Aussage passed ist. Eine Aussage failed heißt 'changes_requested'; eine unverifiable heißt 'needs_human'.",
  ].join("\n");
}

/**
 * The order of a rework round (H5c): the claims QA found not met, each by its key with what QA found, then what has to
 * stay shown and what QA said beside the contract. Without a failed claim it is QA's findings as they are.
 */
export function reworkOrder(claims: readonly Claim[], review: { summary: string | null; findings: string | null }): string {
  let findings: string[] = [];
  try {
    const parsed: unknown = JSON.parse(review.findings ?? "[]");
    if (Array.isArray(parsed)) findings = parsed.filter((entry): entry is string => typeof entry === "string");
  } catch {
    findings = review.findings ? [review.findings] : [];
  }
  const failed = claims.filter((claim) => claim.state === "failed");
  if (!failed.length) return `QA hat Nacharbeit verlangt. Befund: ${review.summary ?? ""}\n${findings.map((entry) => `- ${entry}`).join("\n")}`.trim();
  const keys = new Set(failed.map((claim) => claim.key));
  // What the platform wrote into the findings for a failed claim stands above with the claim itself.
  const beside = findings.filter((entry) => !keys.has(entry.split(" ")[0] ?? ""));
  const shown = claims.filter((claim) => claim.state === "passed").map((claim) => claim.key);
  const open = claims.filter((claim) => claim.state === "open" || claim.state === "unverifiable").map((claim) => claim.key);
  return [
    `QA hat Nacharbeit verlangt. Dein Auftrag dieser Runde: ${failed.length === 1 ? "die nicht erfüllte Prüfaussage" : "die nicht erfüllten Prüfaussagen"}.`,
    ...failed.map((claim) => `- ${claimLine(claim)}\n  Befund der QA: ${claim.proof ?? "ohne Befund"}${claim.failures > 1 ? ` (zum ${claim.failures}. Mal)` : ""}`),
    shown.length ? `Schon belegt, das muss so bleiben: ${shown.join(", ")}.` : "",
    open.length ? `Noch nicht geprüft: ${open.join(", ")}.` : "",
    "Nenne in der Übergabe je Aussage, womit sie jetzt zu zeigen ist.",
    review.summary || beside.length ? `Weitere Befunde der QA: ${review.summary ?? ""}\n${beside.map((entry) => `- ${entry}`).join("\n")}`.trim() : "",
  ].filter(Boolean).join("\n");
}

/** One claim as a line: "A1 WENN …, DANN … (Beleg: Test – …)". */
export function claimLine(claim: Pick<Claim, "key" | "when" | "then" | "evidence" | "with">): string {
  return `${claim.key} WENN ${claim.when}, DANN ${claim.then} (Beleg: ${EVIDENCE_LABEL[claim.evidence]} – ${claim.with})`;
}

/** The claims as the block a run on the ticket reads; "" for a ticket without any (filed before H5a, or by hand). */
export function claimsBrief(claims: readonly Claim[]): string {
  if (!claims.length) return "";
  return [
    "Prüfaussagen (vor der Arbeit festgelegt; jede muss am Ende mit dem genannten Beleg zu zeigen sein):",
    ...claims.map((claim) => `- ${claimLine(claim)}`),
  ].join("\n");
}
