import { cn } from "@ugur/core";
import { Dot } from "@/src/ui/parts";
import { STATE, type Connection } from "../../connection-types";

/** The state of a connection in a dot and a word; a broken one is red. */
export function StateMark({ state }: { state: Connection["state"] }) {
  const { label, tone } = STATE[state];
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs">
      <Dot tone={tone} />
      <span className={cn(state === "error" ? "font-medium text-destructive" : "text-muted-foreground")}>{label}</span>
    </span>
  );
}

/** Why a connection is not ready, in the words of the API. Red only where something is broken. */
export function StateReason({ connection }: { connection: Pick<Connection, "state" | "reason"> }) {
  if (!connection.reason) return null;
  return <p className={cn("text-xs break-words", connection.state === "error" ? "text-destructive" : "text-muted-foreground")}>{connection.reason}</p>;
}
