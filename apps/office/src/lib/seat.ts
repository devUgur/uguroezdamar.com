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

/** The part of a seat these words need; both features' seats fit. */
export interface SeatFacts {
  kind: "node" | "cloud";
  status: "online" | "offline";
  /** Missing from an API before it told readiness apart from the connection. */
  readiness?: Readiness;
  sameMachineAs?: { seatId: string; name: string; certain: boolean } | null;
  device: SeatDevice | null;
  capabilities: { containers: boolean; coders: string[] } | null;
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
  offline: { label: "Nicht verbunden", hint: "Den Agenten auf diesem Rechner starten." },
  silent: { label: "Kein Lebenszeichen", hint: "Die Verbindung steht noch, aber der Rechner meldet sich nicht mehr. Schläft er, oder ist das Netz weg? Sonst den Agenten neu starten." },
  no_containers: { label: "Docker läuft nicht", hint: "Docker Desktop starten. Der Rechner meldet es beim nächsten Lebenszeichen, spätestens nach vier Minuten. Seine Coding-CLIs nennt er erst, wenn Docker läuft." },
  no_coder: { label: "Kein Coding-CLI angemeldet", hint: "Eines deiner Abos für diesen Rechner anmelden: claude, codex oder copilot." },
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
