import { Input } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Labeled } from "@/src/ui/parts";
import { saveLimits } from "../../actions";

export interface LimitValues {
  dailyUsd: number | null;
  ticketUsd: number | null;
  maxParallel: number | null;
  version: number;
}

interface LimitsFormProps {
  /** Empty: for everything. */
  projectId: string;
  values: LimitValues;
  fallback: { dailyUsd: number | null; ticketUsd: number | null; maxParallel: number };
  canManage: boolean;
}

/** The owner's limits for everything, or for one project. An empty field means the default. */
export function LimitsForm({ projectId, values, fallback, canManage }: LimitsFormProps) {
  const number = (name: "dailyUsd" | "ticketUsd" | "maxParallel", label: string, step: string) => (
    <Labeled label={label}>
      <Input type="number" name={name} min={0} step={step} defaultValue={values[name] ?? ""} placeholder={fallback[name] === null ? "kein eigenes" : String(fallback[name])} disabled={!canManage} className="h-9" />
    </Labeled>
  );
  return (
    <ActionForm action={saveLimits} values={{ projectId, version: values.version }} className="grid items-end gap-3 @xl:grid-cols-[1fr_1fr_1fr_auto]" aria-label={projectId ? `Limits von ${projectId}` : "Limits für alle Projekte"}>
      {number("dailyUsd", "Je Tag ($)", "0.5")}
      {number("ticketUsd", "Je Ticket ($)", "0.1")}
      {number("maxParallel", "Tickets gleichzeitig", "1")}
      {canManage ? <Submit className="h-9">Speichern</Submit> : null}
    </ActionForm>
  );
}
