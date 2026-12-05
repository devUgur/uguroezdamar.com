import type { Env } from "../env.ts";
import { parseTaskKey, taskKey } from "../trace/keys.ts";
import { OPEN } from "../workflow/run-store.ts";

/**
 * Open work a new initiative would repeat (05.12.2026). Ugur's answer to an open question of UGR-11 became an initiative
 * of its own, "Nachtrag zu den Tickets …", with a planning, a design step and new tickets beside the ones it meant.
 * Before an initiative starts, its words are compared with the project's open work: tickets not done and initiatives
 * whose planning still runs. Who starts it then amends that work (work_amend) or says it is separate.
 *
 * Without a model: a ticket key in the text (UGR-11) is a match by itself; otherwise the share of shared word stems,
 * measured against the shorter of the two texts, since a short brief inside a long ticket is the usual case. A path
 * counts as its file name, and stems most of the project's open work shares do not count (calibrated on dev,
 * 05.12.2026: "README und CI" found its twin, a home page linking the README did not match the README's epic).
 */
export interface OpenWork {
  id: string;
  key: string | null;
  kind: string;
  title: string;
  status: string;
}

export interface SimilarWork extends OpenWork {
  why: string;
}

const MIN_SHARED = 5;
const MIN_SHARE = 0.3;
const STEM = 6;
const MAX_MATCHES = 4;
/** A stem in more than this share of a project's open work says nothing about any one of them (its name, "readme"). */
const COMMON_SHARE = 0.6;
/** Below this much open work every stem counts. */
const COMMON_MIN = 4;
const STOPWORDS = new Set([
  "aber", "alle", "allen", "alles", "auch", "auf", "aus", "beim", "bitte", "damit", "dann", "dass", "dabei", "dazu", "denn", "dies", "diese", "diesem",
  "diesen", "dieser", "dieses", "doch", "durch", "eine", "einem", "einen", "einer", "eines", "etwa", "etwas", "falls", "für", "ganz", "gibt", "habe",
  "haben", "hat", "heute", "hier", "immer", "jetzt", "kann", "kein", "keine", "keinen", "können", "mehr", "muss", "nach", "nicht", "noch", "nur", "oder",
  "ohne", "schon", "sein", "seine", "sich", "sind", "soll", "sollen", "sollte", "sowie", "über", "ugur", "ugurs", "unter", "viel", "vom", "von", "vor",
  "wenn", "werden", "wieder", "wird", "wurde", "zum", "zur", "zwei", "ticket", "tickets", "vorhaben", "ziel", "kontext", "umfang", "aufgabe", "nachtrag",
  "anlegen", "einarbeiten", "beschreibung", "kriterien", "abnahme", "with", "that", "this", "from", "have", "should",
]);

/** A path counts with its file name only: "apps/office/src/ui/window/StageWindow.tsx" is "stagewindow", not five words. */
function withoutPaths(text: string): string {
  return text.replace(/[\w.@-]*(?:[/\\][\w.@-]+)+/g, (path) => (path.split(/[/\\]/).filter(Boolean).at(-1) ?? "").replace(/\.[a-z0-9]+$/i, ""));
}

/** The word stems of a text: lower case, split at anything but letters and digits, short and common words left out. */
export function stems(text: string): Set<string> {
  const found = new Set<string>();
  for (const word of withoutPaths(text).toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (word.length < 4 || STOPWORDS.has(word) || /^\d+$/.test(word)) continue;
    found.add(word.slice(0, STEM));
  }
  return found;
}

/** How much two texts share: the shared stems and their share of the smaller set. */
export function overlap(a: ReadonlySet<string>, b: ReadonlySet<string>): { shared: number; share: number } {
  let shared = 0;
  for (const stem of a) if (b.has(stem)) shared += 1;
  const smaller = Math.min(a.size, b.size);
  return { shared, share: smaller ? shared / smaller : 0 };
}

/** The stems most of the open work shares; they tell its items apart from nothing. */
export function commonStems(sets: readonly ReadonlySet<string>[]): Set<string> {
  if (sets.length < COMMON_MIN) return new Set();
  const counts = new Map<string, number>();
  for (const set of sets) for (const stem of set) counts.set(stem, (counts.get(stem) ?? 0) + 1);
  return new Set([...counts].filter(([, count]) => count > sets.length * COMMON_SHARE).map(([stem]) => stem));
}

function without(set: ReadonlySet<string>, drop: ReadonlySet<string>): Set<string> {
  return new Set([...set].filter((stem) => !drop.has(stem)));
}

/** The ticket keys a text names ("UGR-11"), upper case. */
export function keysIn(text: string): Set<string> {
  const keys = new Set<string>();
  for (const match of text.matchAll(/\b[A-Za-z][A-Za-z0-9]{1,5}-\d{1,7}\b/g)) {
    const parsed = parseTaskKey(match[0]);
    if (parsed) keys.add(`${parsed.key}-${parsed.number}`);
  }
  return keys;
}

/** Which of the open work a new initiative with this text repeats, the closest first. */
export function similarTo(text: string, open: readonly (OpenWork & { text: string })[]): SimilarWork[] {
  const named = keysIn(text);
  const theirs = open.map((work) => stems(work.text));
  const common = commonStems(theirs);
  const mine = without(stems(text), common);
  const scored: (SimilarWork & { score: number })[] = [];
  open.forEach((work, index) => {
    const { id, key, kind, title, status } = work;
    if (key && named.has(key)) {
      scored.push({ id, key, kind, title, status, why: `nennt ${key}`, score: 2 });
      return;
    }
    const { shared, share } = overlap(mine, without(theirs[index] ?? new Set(), common));
    if (shared >= MIN_SHARED && share >= MIN_SHARE) scored.push({ id, key, kind, title, status, why: `${shared} gemeinsame Begriffe`, score: share });
  });
  return scored.sort((a, b) => b.score - a.score).slice(0, MAX_MATCHES).map(({ score: _score, ...work }) => work);
}

/** The project's open work: tickets not done, and initiatives whose planning has not ended. */
export async function openWork(env: Env, tenantId: string, projectId: string): Promise<(OpenWork & { text: string })[]> {
  const { results } = await env.DB.prepare(
    `SELECT t.id, t.kind, t.title, t.status, t.number, p.key AS project_key, COALESCE(t.description, '') AS description
       FROM tasks t LEFT JOIN projects p ON p.tenant_id = t.tenant_id AND p.id = t.project_id
      WHERE t.tenant_id = ? AND t.project_id = ? AND t.status <> 'done'
        AND (t.kind <> 'initiative' OR EXISTS (
          SELECT 1 FROM workflow_runs r WHERE r.tenant_id = t.tenant_id AND r.task_id = t.id AND r.kind = 'planning' AND r.status IN ${OPEN}
        ))
      ORDER BY t.updated_at DESC LIMIT 200`,
  ).bind(tenantId, projectId).all<{ id: string; kind: string; title: string; status: string; number: number | null; project_key: string | null; description: string }>();
  return results.map((row) => ({
    id: row.id,
    key: taskKey(row.project_key, row.number),
    kind: row.kind,
    title: row.title,
    status: row.status,
    text: `${row.title}\n${row.description}`,
  }));
}

/** What a new initiative is told when it would repeat open work; null when it would not. */
export async function duplicateNote(env: Env, tenantId: string, projectId: string, title: string, brief: string): Promise<string | null> {
  const matches = similarTo(`${title}\n${brief}`, await openWork(env, tenantId, projectId));
  if (!matches.length) return null;
  const list = matches.map((work) => `${work.key ?? work.id} „${work.title}“ (${work.kind === "initiative" ? "Vorhaben in Planung" : work.status}; ${work.why})`).join("; ");
  return `Dazu gibt es schon offene Arbeit: ${list}. Ergänze sie mit work_amend (Ugurs Worte, je Ticket oder Vorhaben), statt ein neues Vorhaben anzulegen. Ist es wirklich eigene Arbeit, rufe erneut mit separate: true auf.`;
}
