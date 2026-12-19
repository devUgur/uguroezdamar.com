import { Badge } from "@ugur/ui";
import type { TaskClaim } from "../../types";

interface TaskClaimsProps {
  claims: TaskClaim[];
}

const EVIDENCE: Record<TaskClaim["evidence"], string> = { test: "Test", command: "Befehl", response: "Antwort", code: "Stelle im Code" };
const STATE: Record<TaskClaim["state"], string> = { open: "offen", passed: "belegt", failed: "nicht erfüllt", unverifiable: "nicht prüfbar" };

/**
 * The validation contract of a ticket (hardening plan H5): what has to be proven when it is done, and with which
 * proof, as the planner wrote it before the work began, and what QA found to each claim. Nothing for a ticket without one.
 */
export function TaskClaims({ claims }: TaskClaimsProps) {
  if (!claims.length) return null;
  const shown = claims.filter((claim) => claim.state === "passed").length;
  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex flex-wrap items-baseline gap-2 font-sans text-sm font-medium">
        Prüfaussagen
        <span className="text-xs font-normal text-muted-foreground">
          {shown} von {claims.length} belegt
        </span>
      </h3>
      <ul className="flex flex-col gap-2">
        {claims.map((claim) => (
          <li key={claim.key} className="flex flex-col gap-1 rounded-lg border border-border/60 p-3 text-sm">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-muted-foreground">{claim.key}</span>
              <Badge variant={claim.state === "failed" ? "destructive" : claim.state === "passed" ? "secondary" : "outline"}>{STATE[claim.state]}</Badge>
              {claim.failures ? <span className="text-xs text-muted-foreground">{claim.failures}× zurückgegeben</span> : null}
            </span>
            <span className="break-words">
              Wenn {claim.when}, dann {claim.then}.
            </span>
            <span className="break-words text-xs text-muted-foreground">
              Beleg: {EVIDENCE[claim.evidence]} · {claim.with}
            </span>
            {claim.proof ? <span className="break-words text-xs text-muted-foreground">Befund: {claim.proof}</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
