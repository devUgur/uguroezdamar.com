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
}

const COLUMNS = "task_id, key, given, expect, evidence, evidence_with, state, proof, checked_at";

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
    ? await db.prepare(`SELECT c.task_id, c.key, c.given, c.expect, c.evidence, c.evidence_with, c.state, c.proof, c.checked_at FROM task_claims c JOIN tasks t ON t.tenant_id = c.tenant_id AND t.id = c.task_id WHERE c.tenant_id = ? AND t.project_id = ? ORDER BY c.task_id, c.position`).bind(tenantId, projectId).all<ClaimRow>()
    : await db.prepare(`SELECT ${COLUMNS} FROM task_claims WHERE tenant_id = ? ORDER BY task_id, position`).bind(tenantId).all<ClaimRow>();
  const byTask = new Map<string, Claim[]>();
  for (const row of results) byTask.set(row.task_id, [...(byTask.get(row.task_id) ?? []), asClaim(row)]);
  return byTask;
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
