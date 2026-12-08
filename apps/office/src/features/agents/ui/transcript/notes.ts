import { CODER_LABELS } from "../../../../lib/seat";

/**
 * The events of a run that are neither text nor a tool, as one short line of the transcript (ADR 0049). Events without
 * a line here (task and board changes, presence) stay out of it; the board and the office show those.
 */
export interface Note {
  text: string;
  tone: "info" | "error";
  /** The conversation the line points to: where the work goes on. */
  threadId?: string;
}

const str = (value: unknown): string => (typeof value === "string" ? value : value === undefined || value === null ? "" : JSON.stringify(value));

const LOCAL_PHASES: Record<string, string> = {
  source: "lädt den Quellstand",
  coding: "das Coding-CLI arbeitet",
  verify: "prüft mit dem Skript „check“",
};

const VERIFY: Record<string, string> = { passed: "grün", failed: "rot", no_check: "kein Skript „check“" };

const CODER: Record<string, string> = CODER_LABELS;
/** The class of model the platform asked for; the model that answered stands at every step. */
const TIER: Record<string, string> = { small: "kleines Modell", standard: "Standardmodell", large: "großes Modell" };

function local(data: Record<string, unknown>): Note | null {
  switch (data.phase) {
    case "started":
      return { tone: "info", text: `Lokal gestartet auf einem gekoppelten Rechner${CODER[str(data.coder)] ? ` mit ${CODER[str(data.coder)]}` : ""}${TIER[str(data.tier)] ? ` (${TIER[str(data.tier)]}${data.raised ? ", nach der Rückgabe der QA eine Klasse höher" : ""})` : ""}${data.branch ? `, Branch ${str(data.branch)}` : ""}` };
    case "progress":
      return { tone: "info", text: `Lokal: ${LOCAL_PHASES[str(data.step)] ?? str(data.step)}` };
    case "committed":
      return { tone: "info", text: `Committet: ${str(data.files)} Datei(en), Prüfung ${VERIFY[str(data.verify)] ?? str(data.verify)}` };
    case "lost":
      return { tone: "error", text: `Lokaler Lauf verloren: ${str(data.reason)}` };
    case "discarded":
      return { tone: "info", text: "Lokales Ergebnis verworfen, der Schritt war schon abgeschlossen" };
    default:
      return null;
  }
}

/** A conversation answered on a machine (ADR 0055). The answer itself is the message; these lines say where it came from. */
function ask(data: Record<string, unknown>): Note | null {
  switch (data.phase) {
    case "started":
      return { tone: "info", text: "Der Rechner hat die Nachricht übernommen" };
    case "progress":
      return { tone: "info", text: `Rechner: ${data.step === "source" ? "lädt den Quellstand" : "das Coding-CLI liest und antwortet"}` };
    case "cloud":
      return { tone: "info", text: `Die Cloud antwortet: ${str(data.reason)}` };
    case "failed":
    case "lost":
      return { tone: "error", text: `Der Rechner hat nicht geantwortet: ${str(data.reason)}` };
    default:
      return null;
  }
}

export function noteOf(type: string, data: Record<string, unknown>): Note | null {
  switch (type) {
    case "approval_requested":
      return { tone: "info", text: `Wartet auf deine Freigabe: ${str(data.summary) || str(data.tool)}` };
    case "approval_decided":
      return { tone: "info", text: `Freigabe ${data.approved ? "erteilt" : "abgelehnt"}: ${str(data.tool)}` };
    case "policy_allowed":
      return { tone: "info", text: `Automatisch erlaubt: ${str(data.detail) || str(data.tool)}` };
    case "stage_paused":
      return { tone: "info", text: `Etappe ${str(data.stage)} beendet, geht weiter` };
    case "workflow_handoff":
      // Each step of a flow is its own conversation: this one ended, the next step works there.
      return { tone: "info", text: `Weiter im nächsten Schritt: ${str(data.label) || str(data.step)}`, ...(typeof data.nextThreadId === "string" ? { threadId: data.nextThreadId } : {}) };
    case "run_resumed":
      return { tone: "info", text: `Nach einem Neustart der Plattform weitergemacht (Schritt ${str(data.step)})` };
    case "error":
      return { tone: "error", text: `Fehler: ${str(data.message)}` };
    case "budget_blocked":
      return { tone: "error", text: "Budget erreicht, der Lauf ist angehalten" };
    case "budget_free":
      return { tone: "info", text: str(data.text) || "Budget aufgebraucht, es geht mit kostenlosen Modellen weiter" };
    case "models_busy":
      return { tone: "info", text: "Alle passenden Modelle sind gerade ausgelastet; der Schritt wartet und geht von selbst weiter" };
    case "stopped":
      return { tone: "info", text: "Gestoppt" };
    case "sandbox_run":
      return { tone: data.ok ? "info" : "error", text: `Prüflauf ${str(data.command)}${data.way === "node" ? " auf dem Rechner" : ""}: ${data.ok ? "grün" : "rot"}` };
    case "code_verified":
      return { tone: data.state === "failed" ? "error" : "info", text: `Prüfung ${VERIFY[str(data.state)] ?? str(data.state)}` };
    case "local_implementation":
      return local(data);
    case "local_ask":
      return ask(data);
    case "implementation_placed":
      return { tone: "info", text: data.where === "waiting" && str(data.reason).startsWith("Alle passenden Modelle") ? `Wartet: ${str(data.reason)}` : `${data.where === "waiting" ? "Wartet auf einen Rechner" : "Umsetzung in der Cloud"}: ${str(data.reason)}` };
    default:
      return null;
  }
}
