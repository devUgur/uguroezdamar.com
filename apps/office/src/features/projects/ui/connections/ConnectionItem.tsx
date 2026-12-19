import Link from "next/link";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { projectFile } from "@/src/lib/scope";
import { ago, when } from "@/src/lib/time";
import { textLink } from "@/src/ui/parts";
import { checkConnection } from "../../connection-actions";
import { usersOf, type ListedConnection } from "../../connection-types";
import { StateMark, StateReason } from "./ConnectionState";

interface ConnectionItemProps {
  connection: ListedConnection;
  /** The names of the capabilities, by id. */
  capabilityLabel: (id: string) => string;
  /** The owner may ask the provider now; false where the plugin has nothing to ask. */
  canCheck: boolean;
}

/** One connection of the account: its state with the reason, what it can do, and the projects that use it. */
export function ConnectionItem({ connection, capabilityLabel, canCheck }: ConnectionItemProps) {
  const users = usersOf(connection);
  // Most details of what the platform provides say so themselves; it is not said twice.
  const provided = connection.owner === "platform" && !/plattform/i.test(connection.detail ?? "") ? "von der Plattform gestellt" : null;
  const facts = [connection.detail, provided, connection.capabilities.map(capabilityLabel).join(", ") || null].filter(Boolean);
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3">
      <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="font-medium break-words">{connection.label}</span>
          <StateMark state={connection.state} />
        </p>
        <StateReason connection={connection} />
        {facts.length ? <p className="text-xs text-muted-foreground">{facts.join(" · ")}</p> : null}
        <p className="text-xs text-muted-foreground">
          {users.length
            ? users.map((user, index) => (
                <span key={user.id}>
                  {index ? ", " : "Genutzt von "}
                  <Link href={projectFile(user.id, "connections")} className={textLink}>
                    {user.name}
                  </Link>
                  {user.bound ? " (gewählt)" : null}
                </span>
              ))
            : connection.capabilities.length
              ? "Von keinem Projekt genutzt"
              : "Trägt die Plattform selbst, kein Projekt"}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {connection.checkedAt ? (
          <time dateTime={new Date(connection.checkedAt * 1000).toISOString()} title={when(connection.checkedAt)} className="text-xs text-muted-foreground">
            Stand {ago(connection.checkedAt)}
          </time>
        ) : null}
        {canCheck ? (
          <ActionForm action={checkConnection} values={{ connectionId: connection.id }}>
            <Submit variant="outline">Prüfen</Submit>
          </ActionForm>
        ) : null}
      </div>
    </li>
  );
}
