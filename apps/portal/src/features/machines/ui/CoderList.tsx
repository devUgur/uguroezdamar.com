import { coderStates } from "../setup";
import type { Seat, Stage } from "../types";
import { CopyBlock } from "./CopyBlock";

/** The plans this machine can work with. Signing in happens on the machine; the portal only shows the command. */
export function CoderList({ seat, stage }: { seat: Seat; stage: Stage }) {
  return (
    <details className="border-t border-border pt-3 text-sm">
      <summary className="cursor-pointer text-xs font-medium uppercase tracking-wide text-muted-foreground">Coding CLIs and plans</summary>
      <ul className="mt-3 flex flex-col gap-3">
        {coderStates(seat, stage).map((coder) => (
          <li key={coder.id} className="flex min-w-0 flex-col gap-1.5">
            <p>
              <span className="font-medium">{coder.label}</span>
              <span className="text-muted-foreground">
                {" "}
                · {coder.plan} · {coder.signedIn ? "signed in" : coder.found ? "installed here, not signed in for this node" : "not signed in"}
              </span>
            </p>
            {coder.signedIn ? null : <CopyBlock command={coder.command} label={`${coder.label} sign-in`} />}
          </li>
        ))}
      </ul>
    </details>
  );
}
