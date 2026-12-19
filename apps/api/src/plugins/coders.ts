import { CODER_LABELS, coderOutKey, DEFAULT_ACCOUNT_LABEL, type NodeCoder } from "../nodes/port.ts";
import { listSeats, type Seat, type SeatBlocker } from "../work/seats.ts";
import { PLUGIN_CONTRACT, type Connection, type Plugin, type ProjectFacts } from "./contract.ts";

const MANAGE = "/settings/machines";
export const CLOUD_CODER = "coder:cloud";

/** Why a machine that is connected cannot take a ticket, in the words of the seat's own page. */
const BLOCKED: Record<Exclude<SeatBlocker, "offline" | "coder_paused" | "no_coder">, string> = {
  silent: "gibt kein Lebenszeichen",
  no_containers: "hat kein laufendes Docker",
};

function ofMachine(seat: Seat, coder: NodeCoder, out: string | null): Pick<Connection, "state" | "reason"> {
  const machine = `Der Rechner „${seat.name}“`;
  if (seat.status !== "online") return { state: "warning", reason: `${machine} ist nicht verbunden.` };
  const blocker = seat.readiness.blockers.find((entry): entry is keyof typeof BLOCKED => entry in BLOCKED);
  if (blocker) return { state: "warning", reason: `${machine} ${BLOCKED[blocker]}.` };
  // What the CLI itself said last (nodes/coder-pause.ts): a dead sign-in is broken, a used-up plan only rests.
  if (out === "auth") return { state: "error", reason: `Die Anmeldung von ${CODER_LABELS[coder]} auf „${seat.name}“ gilt nicht mehr. Melde das CLI dort neu an (pnpm ugur node up).` };
  if (out) return { state: "warning", reason: `Das Kontingent von ${CODER_LABELS[coder]} ist aufgebraucht; es pausiert und wird von selbst wieder versucht.` };
  return { state: "ok", reason: null };
}

/**
 * Coding CLIs with a plan or a key (ADR 0052, 0057): one connection per CLI signed in on a machine, and the cloud
 * workplace. Nothing is stored for them; a machine names its CLIs and accounts in its heartbeat.
 */
export const codingClis: Plugin = {
  id: "coder",
  label: "Coding-CLIs und Arbeitsplätze",
  contract: PLUGIN_CONTRACT,
  text: "Claude Code, Codex und andere CLIs, angemeldet auf deinen Rechnern mit deinem Abo, dazu der Arbeitsplatz in der Cloud.",
  capabilities: ["code.execute"],
  fields: [{ name: "login", label: "Anmeldung des CLI auf dem Rechner (pnpm ugur node up)", secret: true }],
  rights: [],
  cost: { kind: "plan", text: "Ein Abo hat ein Kontingent statt eines Preises je Aufruf; es steht unter Verbrauch · Kontingente." },
  manage: MANAGE,

  async connections(env, tenantId) {
    const seats = await listSeats(env, tenantId);
    const out: Connection[] = [];
    for (const seat of seats) {
      if (seat.kind === "cloud") {
        out.push({ id: CLOUD_CODER, plugin: "coder", key: "cloud", label: "Cloud-Arbeitsplatz", owner: "platform", capabilities: ["code.execute"], state: "ok", reason: null, checkedAt: null, detail: "Container der Plattform, setzt mit einem API-Modell um", projectId: null, manage: MANAGE });
        continue;
      }
      const nodeId = seat.id.replace(/^node:/, "");
      const coders = seat.capabilities?.coders ?? [];
      const outs = await Promise.all(coders.map((coder) => env.CONFIG.get(coderOutKey(nodeId, coder)).catch(() => null)));
      coders.forEach((coder, index) => {
        const account = seat.capabilities?.accounts?.find((entry) => entry.coder === coder);
        const plan = account ? `${account.mode === "api" ? "API-Schlüssel" : "Abo"} „${account.label}“` : DEFAULT_ACCOUNT_LABEL;
        out.push({
          id: `coder:${nodeId}:${coder}`,
          plugin: "coder",
          key: `${nodeId}:${coder}`,
          label: `${CODER_LABELS[coder]} auf „${seat.name}“`,
          owner: "account",
          capabilities: ["code.execute"],
          ...ofMachine(seat, coder, outs[index] ?? null),
          checkedAt: seat.lastSeenAt,
          detail: plan,
          projectId: seat.projectId,
          manage: MANAGE,
        });
      });
      // A machine without a CLI is paired but offers nothing yet: it is shown, so that the owner sees what is missing.
      if (!coders.length) {
        const offline = seat.status !== "online";
        out.push({
          id: `coder:${nodeId}:none`,
          plugin: "coder",
          key: `${nodeId}:none`,
          label: `Rechner „${seat.name}“`,
          owner: "account",
          capabilities: ["code.execute"],
          state: "warning",
          reason: offline ? `Der Rechner „${seat.name}“ ist nicht verbunden.` : `Auf „${seat.name}“ ist kein Coding-CLI angemeldet, oder Docker läuft nicht.`,
          checkedAt: seat.lastSeenAt,
          detail: null,
          projectId: seat.projectId,
          manage: MANAGE,
        });
      }
    }
    return out;
  },

  /** By the project's placement and chosen CLI (ADR 0055): its machines, the cloud, or both. */
  uses(project: ProjectFacts, _capability, connections) {
    const machines = connections.filter((entry) => entry.key !== "cloud" && (!entry.projectId || entry.projectId === project.id) && (!project.coder || entry.key.endsWith(`:${project.coder}`)));
    const cloud = connections.filter((entry) => entry.key === "cloud");
    if (project.placement === "cloud-only") return cloud;
    return project.placement === "local-only" ? machines : [...machines, ...cloud];
  },
};
