import type { Env } from "../env.ts";
import { githubToken } from "../github/credentials.ts";
import { visibleText } from "../tools/foreign.ts";

/**
 * The QA's verdict as a comment on the ticket's pull request (efficiency plan E17): until now it stayed in the
 * platform, and whoever read the pull request on GitHub saw nothing of it. The platform writes the comment itself
 * from the stored verdict, so it costs no model call and cannot be forgotten.
 *
 * Only on an open pull request of the platform's own branch (agent/…) that the mirror of the project knows
 * (work_links, pull_requests): never on a pull request from outside. It never fails its caller.
 */
export interface ReviewVerdict {
  tenantId: string;
  taskId: string;
  reviewId: string;
  verdict: string | null;
  summary: string | null;
  findings: readonly string[];
  claims?: readonly { key: string; state: string }[];
}

const VERDICT: Record<string, string> = { pass: "bestanden", changes_requested: "Änderungen verlangt", needs_human: "an den Owner übergeben" };
const CLAIM: Record<string, string> = { proven: "belegt", failed: "nicht erfüllt", open: "offen", unproven: "nicht belegt" };
const MAX_CHARS = 4_000;
const line = (value: string, max: number) => visibleText(value).replace(/\s+/g, " ").trim().slice(0, max);

/** The comment's text. Model-written parts are single lines, cut, and without what a reader would not see. */
export function reviewCommentBody(review: ReviewVerdict): string {
  const parts = [
    `**QA: ${VERDICT[review.verdict ?? ""] ?? "ohne Urteil"}**`,
    review.summary ? line(review.summary, 1_200) : "",
    review.claims?.length ? ["Prüfaussagen:", ...review.claims.slice(0, 20).map((claim) => `- ${line(claim.key, 80)}: ${CLAIM[claim.state] ?? line(claim.state, 40)}`)].join("\n") : "",
    review.findings.length ? ["Befunde:", ...review.findings.slice(0, 10).map((finding) => `- ${line(finding, 400)}`)].join("\n") : "",
    `---\nGeschrieben von der Plattform aus dem Urteil des QA-Agenten (Prüfung ${review.reviewId.slice(0, 8)}). Kein Merge, keine Freigabe.`,
  ].filter(Boolean);
  return parts.join("\n\n").slice(0, MAX_CHARS);
}

export async function commentReview(env: Env, review: ReviewVerdict): Promise<{ number: number } | null> {
  try {
    if (!review.verdict) return null;
    const pull = await env.DB.prepare(
      `SELECT p.number, pr.repo FROM work_links l
         JOIN pull_requests p ON p.tenant_id = l.tenant_id AND p.project_id = l.project_id AND p.number = CAST(l.ref AS INTEGER)
         JOIN projects pr ON pr.tenant_id = l.tenant_id AND pr.id = l.project_id
        WHERE l.tenant_id = ? AND l.task_id = ? AND l.kind = 'pull_request' AND l.state <> 'rejected' AND p.state = 'open' AND p.head_ref LIKE 'agent/%' AND pr.repo IS NOT NULL
        ORDER BY p.number DESC LIMIT 1`,
    ).bind(review.tenantId, review.taskId).first<{ number: number; repo: string }>();
    if (!pull) return null;
    const token = await githubToken(env, review.tenantId, pull.repo.split("/")[0] ?? "");
    const response = await fetch(`https://api.github.com/repos/${pull.repo}/issues/${pull.number}/comments`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "uguroezdamar-api", "x-github-api-version": "2022-11-28", "content-type": "application/json" },
      body: JSON.stringify({ body: reviewCommentBody(review) }),
    });
    if (!response.ok) {
      console.error(`review comment: GitHub ${response.status} für #${pull.number}`);
      return null;
    }
    return { number: pull.number };
  } catch (error) {
    console.error("review comment not written", error instanceof Error ? error.message : error);
    return null;
  }
}
