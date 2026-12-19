/**
 * What a workplace says about itself, in words: whether it can take work, what is missing, which computer it is. The
 * inspector and the settings show the same seat (GET /api/seats) and read it here, so both say the same.
 */
export type SeatBlocker = "offline" | "silent" | "no_containers" | "no_coder" | "coder_paused";
export type ReadyState = "ready" | "working" | "waiting" | "blocked" | "offline";

export interface Readiness {
  state: ReadyState;
  blockers: SeatBlocker[];
}

export interface SeatDevice {
  hostname?: string | null;
  platform: string | null;
  architecture?: string | null;
  logicalCpus: number | null;
  memoryBytes: number | null;
}

/** The account behind a CLI's sign-in on a machine: the owner's name for it, and whether it is a plan or an API key. */
export interface SeatAccount {
  coder: string;
  mode: "subscription" | "api";
  label: string;
}

/** The part of a seat these words need; both features' seats fit. */
export interface SeatFacts {
  kind: "node" | "cloud";
  status: "online" | "offline";
  /** Missing from an API before it told readiness apart from the connection. */
  readiness?: Readiness;
  sameMachineAs?: { seatId: string; name: string; certain: boolean } | null;
  device: SeatDevice | null;
  capabilities: { containers: boolean; coders: string[]; accounts?: SeatAccount[] } | null;
  lastSeenAt: number | null;
  jobs: { status?: "running" | "waiting_approval" }[];
}

export const READY_LABEL: Record<ReadyState, string> = {
  ready: "arbeitsbereit",
  working: "arbeitet",
  waiting: "wartet auf dich",
  blocked: "verbunden, nicht bereit",
  offline: "offline",
};

/** What is missing, and what to do about it. */
export const BLOCKER: Record<SeatBlocker, { label: string; hint: string }> = {
  offline: { label: "Nicht verbunden", hint: "Auf diesem Rechner im Projektordner ausführen. Der Befehl startet Docker, fragt die Passphrase und verbindet." },
  silent: { label: "Kein Lebenszeichen", hint: "Die Verbindung steht noch, aber der Rechner meldet sich nicht mehr. Schläft er, oder ist das Netz weg? Sonst den Agenten neu starten." },
  no_containers: { label: "Docker läuft nicht", hint: "Docker Desktop auf diesem Rechner starten, oder dort den Befehl ausführen: Er startet Docker selbst. Der Rechner meldet es von selbst, meist innerhalb einer Minute. Seine Coding-CLIs nennt er erst, wenn Docker läuft." },
  no_coder: {
    label: "Kein Coding-CLI angemeldet",
    hint: "Der Rechner ist verbunden, hat aber noch kein Abo und kein lokales Modell, mit dem er programmiert. Führe den Befehl auf diesem Rechner aus, im Projektordner, in einem zweiten Terminal neben dem laufenden Agenten. Er fragt, womit (Claude Code, Codex, GitHub Copilot, Z.ai GLM oder ein Modell in Ollama oder LM Studio, wenn es dort läuft), führt durch die Anmeldung und prüft sie. Danach ist der Platz innerhalb einer Minute arbeitsbereit.",
  },
  coder_paused: { label: "Kontingent aufgebraucht oder Anmeldung abgelaufen", hint: "Das Coding-CLI dieses Rechners ist für 30 Minuten ausgesetzt; solange übernimmt ein anderer Platz." },
};

/** Whether the seat takes work; from the seat's own facts where the API does not say it yet. */
export function readinessOf(seat: SeatFacts): Readiness {
  if (seat.readiness) return seat.readiness;
  if (seat.status !== "online") return { state: "offline", blockers: ["offline"] };
  const blockers: SeatBlocker[] = [];
  // Without Docker a machine reports no CLIs at all, so only Docker is known to be missing.
  if (seat.kind === "node" && !seat.capabilities?.containers) blockers.push("no_containers");
  else if (seat.kind === "node" && !seat.capabilities?.coders.length) blockers.push("no_coder");
  if (seat.jobs.length) return { state: seat.jobs.some((job) => job.status !== "waiting_approval") ? "working" : "waiting", blockers };
  return { state: blockers.length ? "blocked" : "ready", blockers };
}

/**
 * The plans a machine can work with, as the platform names them (apps/api nodes/port.ts, NODE_CODERS and CODER_PLACES;
 * a test holds them equal). An id names who receives the code: Z.ai and the two local servers run Claude Code too.
 */
export const CODER_IDS = ["claude", "codex", "copilot", "zai", "ollama", "lmstudio", "platform"] as const;
export type CoderId = (typeof CODER_IDS)[number];
export const CODER_LABELS: Record<CoderId, string> = { claude: "Claude Code", codex: "Codex", copilot: "GitHub Copilot", zai: "Z.ai GLM", ollama: "Ollama (lokal)", lmstudio: "LM Studio (lokal)", platform: "Plattform-Modelle" };
/** Providers that may evaluate what they receive: a strict data policy rules them out. */
export const OPEN_CODERS: readonly CoderId[] = ["zai"];
/** Models on the machine itself: allowed under every policy, taken only when a project chose them. */
export const LOCAL_CODERS: readonly CoderId[] = ["ollama", "lmstudio"];

export const coderLabel = (coder: string): string => CODER_LABELS[coder as CoderId] ?? coder;
export const isCoderId = (value: unknown): value is CoderId => CODER_IDS.includes(value as CoderId);

/** The same under the name dev's pages use. */
export const coderName = coderLabel;

/**
 * An account in words: „Abo Max privat“ or „API-Schlüssel Arbeit“. A model on the machine has no account; in its place
 * stands the model the owner chose there (ADR 0052, addendum 3).
 */
export function accountText(account: Pick<SeatAccount, "mode" | "label">, coder?: string | null): string {
  // The platform's models have no account of the owner's: the router books them (apps/api nodes/model-gateway.ts).
  if (coder === "platform") return "über die Plattform";
  if (LOCAL_CODERS.includes(coder as CoderId)) return account.label === "Abo" ? "lokales Modell" : `Modell „${account.label}“`;
  const kind = account.mode === "api" ? "API-Schlüssel" : "Abo";
  return account.label === kind || account.label === "Abo" ? kind : `${kind} „${account.label}“`;
}

/**
 * The CLIs a machine programs with, each with the account behind it; null while it has none or does not say. An agent
 * from before accounts names only its CLIs.
 */
export function codersText(capabilities: SeatFacts["capabilities"]): string | null {
  if (!capabilities?.coders.length) return null;
  return capabilities.coders
    .map((coder) => {
      const account = capabilities.accounts?.find((entry) => entry.coder === coder);
      return account ? `${coderName(coder)} (${accountText(account, coder)})` : coderName(coder);
    })
    .join(", ");
}

/**
 * How a machine picks the model, in the owner's words. The rule itself is the platform's (apps/api nodes/port.ts,
 * coderTier) and the names are the adapters' (tooling/cli coders/); Codex and Copilot keep their plan's model.
 */
export const MODEL_RULE =
  "Eingebaut arbeitet Claude Code mit Sonnet. Kleine Tickets (Tippfehler, Umbenennen, Doku) gehen an Haiku, kritische (Sicherheit, Architektur, Produktion) an Opus. Z.ai GLM nimmt dafür GLM-5.4 und für kleine Tickets GLM-5.3-Flash; ein lokales Modell ist für alle Tickets das, das du auf dem Rechner gewählt hast. Schickt die QA ein Ticket zurück, läuft die nächste Runde eine Klasse höher. Welches Modell eine Klasse bekommt, stellst du unter Modelle ein; welches lief und über welches Konto, steht unter Aktivität.";

const PLATFORM: Record<string, string> = { win32: "Windows", darwin: "macOS", linux: "Linux" };

export const platformText = (platform: string) => PLATFORM[platform] ?? platform;

/** Memory as the system's own tools show it: 34 016 759 808 bytes are 31,7 GB, not "32". */
export function memoryText(bytes: number): string {
  return `${(bytes / 1024 ** 3).toLocaleString("de-DE", { maximumFractionDigits: 1 })} GB`;
}

/** The computer in one line. */
export function deviceText(device: SeatDevice | null): string {
  return [device?.hostname, device?.platform ? platformText(device.platform) : null, device?.logicalCpus ? `${device.logicalCpus} Kerne` : null, device?.memoryBytes ? memoryText(device.memoryBytes) : null]
    .filter(Boolean)
    .join(" · ");
}

/** How long ago a machine was last heard of (it reports every four minutes). */
export function seenText(lastSeenAt: number, nowMs: number): string {
  const minutes = Math.max(0, Math.round((nowMs / 1000 - lastSeenAt) / 60));
  if (minutes < 1) return "gerade eben";
  if (minutes < 60) return `vor ${minutes} Min.`;
  return new Date(lastSeenAt * 1000).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });
}

/** One computer, paired twice: what to tell the owner. */
export function twinText(twin: NonNullable<SeatFacts["sameMachineAs"]>): string {
  return twin.certain
    ? `Das ist derselbe Computer wie „${twin.name}“. Er wurde zweimal gekoppelt; entferne einen der beiden Arbeitsplätze.`
    : `Das ist vermutlich derselbe Computer wie „${twin.name}“ (gleiche Kerne, gleicher Speicher). Wurde er zweimal gekoppelt, entferne einen der beiden Arbeitsplätze.`;
}
