import type { DeliveryStep, OfficeDelivery } from "../../types";

type Progress = NonNullable<DeliveryStep["progress"]>;

/** The way of a job on a machine, in order. "started" is the job on its way to the machine. */
export const MACHINE_PHASES: { phase: Exclude<Progress["phase"], "started">; label: string }[] = [
  { phase: "source", label: "Code holen" },
  { phase: "coding", label: "Programmieren" },
  { phase: "verify", label: "Prüfen" },
  { phase: "delivering", label: "Abliefern" },
];

export const DOING: Record<Progress["phase"], string> = {
  started: "Auftrag übergeben",
  source: "holt den Code",
  coding: "programmiert",
  verify: "prüft",
  delivering: "liefert ab",
};

/** The step a workflow works on right now; none while it waits for Ugur or is over. */
export function runningStep(delivery: OfficeDelivery | null | undefined): DeliveryStep | null {
  if (delivery?.status !== "running") return null;
  return delivery.steps.findLast((step) => step.status === "running") ?? null;
}

/** How long, in minutes and hours; seconds would suggest a precision the reports do not have. */
export function duration(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return "unter 1 Min.";
  if (minutes < 60) return `${minutes} Min.`;
  return `${Math.floor(minutes / 60)} Std. ${minutes % 60} Min.`;
}

/** What happens in a running step, in one line. `now` is null until the browser knows the time. */
export function progressLine(step: DeliveryStep, now: number | null): string {
  const doing = step.progress ? `${DOING[step.progress.phase]} auf ${step.progress.machine ?? "deinem Rechner"}` : step.label;
  const since = step.progress?.startedAt ?? step.startedAt;
  return now !== null && since ? `${doing} · seit ${duration(now - since)}` : doing;
}
