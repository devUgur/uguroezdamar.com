/**
 * The order of a rotation of PROVIDER_KEYS_SECRET (ADR 0076), apart from where the secrets live, so that it is tested
 * without Infisical or GitHub. The rule behind every step: the old secret is never dropped from anywhere before it is
 * safely kept as the previous one, so no failure in between can make a stored value unreadable.
 */
export const CURRENT = "PROVIDER_KEYS_SECRET";
export const PREVIOUS = "PROVIDER_KEYS_SECRET_PREVIOUS";

export interface SecretPorts {
  /** The value kept in the platform's own store (Infisical prod); null when it is not there or cannot be read. */
  read(name: string): string | null;
  write(name: string, value: string): boolean;
  remove(name: string): boolean;
  /** The copy the deploy workflow reads (GitHub Actions secret). */
  deploySet(name: string, value: string): boolean;
  deployRemove(name: string): boolean;
  random(): string;
}

export interface Outcome {
  ok: boolean;
  /** What was done, in order. Names only. */
  done: string[];
  error?: string;
}

export function beginRotation(ports: SecretPorts): Outcome {
  const done: string[] = [];
  const fail = (error: string): Outcome => ({ ok: false, done, error });
  const current = ports.read(CURRENT);
  if (!current) return fail(`${CURRENT} ist nicht lesbar. Nichts geändert.`);
  // A second rotation on top of an open one would overwrite the only copy of the secret older rows may still need.
  if (ports.read(PREVIOUS)) return fail(`Ein Wechsel ist schon im Gang (${PREVIOUS} ist gesetzt). Erst abschließen: pnpm ugur api keys finish.`);

  if (!ports.write(PREVIOUS, current) || ports.read(PREVIOUS) !== current) return fail(`${PREVIOUS} ließ sich nicht sichern. Nichts geändert.`);
  done.push(`${PREVIOUS} gesichert`);
  if (!ports.deploySet(PREVIOUS, current)) {
    ports.remove(PREVIOUS);
    return fail(`${PREVIOUS} ließ sich nicht an die Auslieferung geben. Zurückgenommen, nichts geändert.`);
  }
  done.push(`${PREVIOUS} an die Auslieferung gegeben`);

  const next = ports.random();
  if (!ports.write(CURRENT, next) || ports.read(CURRENT) !== next) {
    ports.write(CURRENT, current);
    return fail(`Der neue ${CURRENT} ließ sich nicht ablegen. Der alte gilt weiter; ${PREVIOUS} bleibt gesetzt und schadet nicht.`);
  }
  done.push(`neuer ${CURRENT} abgelegt`);
  if (!ports.deploySet(CURRENT, next)) {
    // The store and the deploy copy must not disagree: back to the old value in the store.
    ports.write(CURRENT, current);
    return fail(`Der neue ${CURRENT} ließ sich nicht an die Auslieferung geben. Der alte gilt weiter; ${PREVIOUS} bleibt gesetzt und schadet nicht.`);
  }
  done.push(`neuer ${CURRENT} an die Auslieferung gegeben`);
  return { ok: true, done };
}

/** What one stage's API says after every part was walked. */
export interface StageReport {
  stage: string;
  /** The API answered and knows the route. */
  reachable: boolean;
  /** The API runs with the previous secret set, so it is on the new one. */
  rotating: boolean;
  previous: number;
  unreadable: number;
}

/** Why the previous secret may not go yet; empty when it may. */
export function blockers(reports: readonly StageReport[]): string[] {
  const out: string[] = [];
  for (const report of reports) {
    if (!report.reachable) out.push(`${report.stage}: Die API antwortet nicht oder kennt den Wechsel noch nicht.`);
    else if (!report.rotating) out.push(`${report.stage}: Die API läuft noch ohne ${PREVIOUS}, also mit dem alten Schlüssel. Erst ausliefern, dann neu verschlüsseln.`);
    else if (report.previous > 0) out.push(`${report.stage}: ${report.previous} Werte liegen noch unter dem alten Schlüssel (pnpm ugur api keys rotate --stage ${report.stage} --apply).`);
    else if (report.unreadable > 0) out.push(`${report.stage}: ${report.unreadable} Werte öffnet kein Schlüssel. Erst klären, der alte Schlüssel könnte der richtige sein.`);
  }
  return out;
}

export function finishRotation(ports: SecretPorts, reports: readonly StageReport[]): Outcome {
  const done: string[] = [];
  const blocked = blockers(reports);
  if (blocked.length) return { ok: false, done, error: blocked.join("\n") };
  if (!ports.read(PREVIOUS)) return { ok: true, done: [`${PREVIOUS} war schon entfernt`] };
  // First where it is used, last where it is kept: a failure leaves the copy that can be given out again.
  if (!ports.deployRemove(PREVIOUS)) return { ok: false, done, error: `${PREVIOUS} ließ sich nicht aus der Auslieferung entfernen. Nichts geändert.` };
  done.push(`${PREVIOUS} aus der Auslieferung entfernt`);
  if (!ports.remove(PREVIOUS)) return { ok: false, done, error: `${PREVIOUS} ließ sich nicht aus der Ablage entfernen; dort liegt er noch.` };
  done.push(`${PREVIOUS} aus der Ablage entfernt`);
  return { ok: true, done };
}
