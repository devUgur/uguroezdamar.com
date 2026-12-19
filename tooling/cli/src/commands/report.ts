import { agentApi } from "../lib/agent-api.ts";
import type { Stage } from "../lib/stages.ts";

/**
 * `pnpm ugur report <projekt> [--days 7] [--stage]`: what a project's team got done per day, and why the rest did not
 * get done. It reads only what the agent API already records: the tickets and each ticket's timeline (efficiency plan
 * E13). Nothing is written. The question it answers is throughput: tickets finished against tickets laid back, runs
 * and their cost, the verdicts of the QA, and the reasons that come up most often.
 */
export interface ReportTask {
  id: string;
  key: string | null;
  title: string;
  status: string;
  /** Seconds or milliseconds; the API stores both (work/timeline.ts). */
  updatedAt: number;
  completedAt?: number | null;
  latestReview?: { status: string | null; verdict: string | null; summary: string | null; createdAt: number | null } | null;
}

/** One line of the autopilot's log (GET /api/autopilot). */
export interface AutopilotStep {
  move: string;
  outcome: string;
  detail: string | null;
  at: number;
}

export type ReportEntry = { at: number; kind: string; from?: string; to?: string; reason?: string | null; status?: string; verdict?: string | null; summary?: string | null; costUsd?: number; step?: string };

export interface ReportDay {
  day: string;
  done: number;
  laidBack: number;
  runs: number;
  failedRuns: number;
  costUsd: number;
  verdicts: Record<string, number>;
}

export interface Report {
  days: ReportDay[];
  /** Why tickets went back or steps failed, most frequent first. */
  reasons: { reason: string; count: number; tickets: string[] }[];
  /** Tickets by status, as they stand now. */
  now: Record<string, number>;
  /** Tickets finished in the window, oldest first. */
  finished: { key: string; title: string; day: string }[];
}

const ms = (value: number) => (value < 100_000_000_000 ? value * 1000 : value);
const dayOf = (at: number) => new Date(ms(at)).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });

/**
 * One reason for many tickets: the text up to its first colon, without numbers, ticket titles in quotes or commit
 * hashes. "Umsetzung wurde ohne Ergebnis beendet: 40 Min." and "…: 25 Min." are the same reason.
 */
export function reasonClass(reason: string | null | undefined): string {
  const text = (reason ?? "").split("\n")[0]!.trim();
  if (!text) return "ohne Grund";
  const head = text.split(/: /)[0]!;
  return head.replace(/„[^“]*“/g, "„…“").replace(/\b[0-9a-f]{7,40}\b/g, "…").replace(/\d+/g, "n").replace(/\s+/g, " ").slice(0, 90).trim();
}

/** A ticket went back when it leaves work for the backlog, or is blocked. */
const wentBack = (entry: ReportEntry) => entry.kind === "status" && ((entry.to === "backlog" && entry.from !== "backlog" && entry.from !== "ready") || entry.to === "blocked");

/**
 * A stage whose API has no timeline yet still knows two things of a ticket: when it was finished and what the last QA
 * said. Less than the timeline (no runs, no cost, only the last verdict), and the report says so.
 */
export function entriesWithoutTimeline(task: ReportTask): ReportEntry[] {
  const entries: ReportEntry[] = [];
  if (task.status === "done" && task.completedAt) entries.push({ at: task.completedAt, kind: "status", from: "qa", to: "done" });
  const review = task.latestReview;
  if (review?.createdAt) entries.push({ at: review.createdAt, kind: "verdict", verdict: review.verdict, status: review.status ?? "completed", summary: review.summary });
  return entries;
}

/** What the autopilot laid back, with its reason: "„Titel“ zurück ins Backlog gelegt; der Planer plant neu: <Grund>". */
export function entriesOfAutopilot(log: AutopilotStep[]): { key: string; entry: ReportEntry }[] {
  return log.filter((step) => step.move === "lay_aside" || step.move === "last_round").map((step) => {
    const detail = step.detail ?? "";
    const title = detail.match(/„([^“]*)“/)?.[1] ?? "?";
    // The title may hold a colon itself: the reason is what follows the first colon after it.
    const rest = detail.replace(/„[^“]*“/, "");
    const reason = rest.split(/: /).slice(1).join(": ") || rest.trim();
    return { key: `„${title.slice(0, 40)}“`, entry: { at: step.at, kind: "status", from: "in_progress", to: step.move === "lay_aside" ? "backlog" : "blocked", reason: step.move === "last_round" ? `Letzte Runde – ${reason}` : reason } };
  });
}

export function buildReport(tasks: ReportTask[], timelines: Map<string, ReportEntry[]>, options: { days: number; now: number; loose?: { key: string; entry: ReportEntry }[] }): Report {
  const since = options.now - options.days * 86_400_000;
  const days = new Map<string, ReportDay>();
  for (let offset = options.days - 1; offset >= 0; offset--) {
    const day = dayOf(options.now - offset * 86_400_000);
    days.set(day, { day, done: 0, laidBack: 0, runs: 0, failedRuns: 0, costUsd: 0, verdicts: {} });
  }
  const reasons = new Map<string, { count: number; tickets: Set<string> }>();
  const finished: Report["finished"] = [];
  const now: Record<string, number> = {};
  const note = (reason: string, key: string) => {
    const entry = reasons.get(reason) ?? { count: 0, tickets: new Set<string>() };
    entry.count++;
    entry.tickets.add(key);
    reasons.set(reason, entry);
  };

  for (const task of tasks) {
    now[task.status] = (now[task.status] ?? 0) + 1;
    count(task.key ?? task.id.slice(0, 8), task.title, timelines.get(task.id) ?? []);
  }
  for (const loose of options.loose ?? []) count(loose.key, loose.key, [loose.entry]);

  function count(key: string, title: string, entries: ReportEntry[]): void {
    for (const entry of entries) {
      if (ms(entry.at) < since) continue;
      const day = days.get(dayOf(entry.at));
      if (!day) continue;
      if (entry.kind === "status" && entry.to === "done" && entry.from !== "done") {
        day.done++;
        finished.push({ key, title, day: day.day });
      } else if (wentBack(entry)) {
        day.laidBack++;
        note(reasonClass(entry.reason), key);
      } else if (entry.kind === "run") {
        day.runs++;
        day.costUsd += entry.costUsd ?? 0;
        if (entry.status === "failed") day.failedRuns++;
      } else if (entry.kind === "verdict") {
        const verdict = entry.verdict ?? (entry.status === "running" ? "läuft" : "ohne Urteil");
        day.verdicts[verdict] = (day.verdicts[verdict] ?? 0) + 1;
        if (verdict === "needs_human") note(`QA: ${reasonClass(entry.summary)}`, key);
      } else if (entry.kind === "step" && entry.status === "failed") {
        note(`Schritt ${entry.step ?? "?"}: ${reasonClass(entry.summary)}`, key);
      }
    }
  }
  return {
    days: [...days.values()],
    reasons: [...reasons].map(([reason, entry]) => ({ reason, count: entry.count, tickets: [...entry.tickets].sort() })).sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)),
    now,
    finished: finished.sort((a, b) => a.day.localeCompare(b.day)),
  };
}

const VERDICT: Record<string, string> = { pass: "bestanden", changes_requested: "Änderungen", needs_human: "an dich", läuft: "läuft" };
const STATUS_ORDER = ["backlog", "ready", "in_progress", "review", "qa", "blocked", "done"];

export function renderReport(projectId: string, stage: string, report: Report): string[] {
  const lines = [`Bericht ${projectId} auf ${stage}, letzte ${report.days.length} Tage`, ""];
  lines.push("Tag         erledigt  zurück  Läufe  rot   Kosten  QA");
  for (const day of report.days) {
    const verdicts = Object.entries(day.verdicts).map(([verdict, count]) => `${count} ${VERDICT[verdict] ?? verdict}`).join(", ");
    lines.push(`${day.day}  ${String(day.done).padStart(8)}  ${String(day.laidBack).padStart(6)}  ${String(day.runs).padStart(5)}  ${String(day.failedRuns).padStart(3)}  ${`$${day.costUsd.toFixed(2)}`.padStart(7)}  ${verdicts || "–"}`);
  }
  const sum = (pick: (day: ReportDay) => number) => report.days.reduce((total, day) => total + pick(day), 0);
  const done = sum((day) => day.done);
  const back = sum((day) => day.laidBack);
  const cost = sum((day) => day.costUsd);
  lines.push("", `Summe: ${done} erledigt, ${back} zurückgelegt, ${sum((day) => day.runs)} Läufe, $${cost.toFixed(2)}${done && cost ? `, $${(cost / done).toFixed(2)} je erledigtem Ticket` : ""}.`);
  lines.push(`Jetzt: ${STATUS_ORDER.filter((status) => report.now[status]).map((status) => `${report.now[status]} ${status}`).join(", ") || "keine Tickets"}.`);
  if (report.finished.length) {
    lines.push("", "Erledigt:");
    for (const entry of report.finished) lines.push(`  ${entry.day}  ${entry.key}  ${entry.title.slice(0, 80)}`);
  }
  if (report.reasons.length) {
    lines.push("", "Warum es nicht weiterging (häufigste zuerst):");
    for (const entry of report.reasons.slice(0, 10)) lines.push(`  ${String(entry.count).padStart(3)}×  ${entry.reason}  (${entry.tickets.slice(0, 6).join(", ")}${entry.tickets.length > 6 ? ", …" : ""})`);
  }
  return lines;
}

export async function report(stage: Stage, projectId: string | undefined, daysText: string | undefined): Promise<number> {
  const days = Number(daysText ?? 7);
  if (!projectId || !Number.isInteger(days) || days < 1 || days > 60) {
    console.error("Usage: pnpm ugur report <projekt> [--days 1..60] [--stage dev|prod]");
    return 1;
  }
  const list = await agentApi<ReportTask[] | { error?: string }>(stage, `/api/tasks?project=${encodeURIComponent(projectId)}`);
  if (!list || list.status !== 200 || !Array.isArray(list.body)) {
    console.error(list ? `Die Agenten-API antwortet mit HTTP ${list.status}.` : "Die Agenten-API ist nicht erreichbar.");
    return 1;
  }
  const tasks = list.body;
  if (!tasks.length) {
    console.error(`${projectId}: keine Tickets. Stimmt der Name? (pnpm ugur autopilot status)`);
    return 1;
  }
  const now = Date.now();
  const since = now - days * 86_400_000;
  // A ticket untouched since before the window has nothing in it.
  const touched = tasks.filter((task) => ms(task.updatedAt) >= since);
  const timelines = new Map<string, ReportEntry[]>();
  // An API from before the timeline (E13) answers 404: asked once, not per ticket.
  const first = touched[0] ? await agentApi<ReportEntry[]>(stage, `/api/tasks/${touched[0].id}/timeline`) : null;
  const hasTimeline = !touched.length || (first?.status === 200 && Array.isArray(first.body));
  let loose: { key: string; entry: ReportEntry }[] = [];
  if (hasTimeline) {
    if (touched[0] && first) timelines.set(touched[0].id, first.body);
    const rest = touched.slice(1);
    for (let index = 0; index < rest.length; index += 6) {
      await Promise.all(rest.slice(index, index + 6).map(async (task) => {
        const timeline = await agentApi<ReportEntry[]>(stage, `/api/tasks/${task.id}/timeline`);
        if (timeline?.status === 200 && Array.isArray(timeline.body)) timelines.set(task.id, timeline.body);
      }));
    }
    if (timelines.size < touched.length) console.error(`Hinweis: ${touched.length - timelines.size} von ${touched.length} Zeitleisten ließen sich nicht lesen; der Bericht ist unvollständig.`);
  } else {
    for (const task of tasks) timelines.set(task.id, entriesWithoutTimeline(task));
    const autopilot = await agentApi<{ projects: { projectId: string; log: AutopilotStep[] }[] }>(stage, "/api/autopilot");
    loose = entriesOfAutopilot(autopilot?.status === 200 ? autopilot.body.projects.find((project) => project.projectId === projectId)?.log ?? [] : []);
    console.error(`Hinweis: Die Agenten-API auf ${stage} hat die Zeitleiste je Ticket noch nicht (HTTP ${first?.status ?? "?"}). Der Bericht zeigt nur Abschlüsse, das letzte QA-Urteil je Ticket und die letzten zehn Schritte des Autopiloten; Läufe und Kosten fehlen.\n`);
  }
  for (const line of renderReport(projectId, stage, buildReport(tasks, timelines, { days, now, loose }))) console.log(line);
  return 0;
}
