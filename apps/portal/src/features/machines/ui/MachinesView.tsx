import type { MachinesPage } from "../types";
import { ConnectSteps } from "./ConnectSteps";
import { MachineCard } from "./MachineCard";

interface MachinesViewProps {
  page: MachinesPage;
  notice?: string;
  actionError?: string;
}

/** /settings/machines: the workplaces where tickets are implemented, and how to add one. */
export function MachinesView({ page, notice, actionError }: MachinesViewProps) {
  const names = new Map(page.projects.map((project) => [project.id, project.name]));
  const projectName = (id: string | null) => (id ? names.get(id) ?? id : "no project");
  const machines = page.seats.filter((seat) => seat.kind === "node");

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-5xl flex-col gap-8 px-5 py-10">
      <header className="flex flex-col gap-2">
        <p className="font-mono text-xs uppercase tracking-wide text-muted-foreground">Settings</p>
        <h1 className="font-serif text-3xl">Machines</h1>
        <p className="max-w-prose text-sm text-muted-foreground">
          Every machine you connect is a workplace with its own developer. It implements one ticket at a time through your Claude subscription; more machines mean more tickets at the same time. Without a free machine the cloud developer takes over.
        </p>
      </header>

      {notice ? <p role="status" className="rounded-md border border-border bg-muted p-3 text-sm">{notice}</p> : null}
      {actionError ?? page.error ? (
        <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
          {actionError ?? page.error}
        </p>
      ) : null}

      <section aria-labelledby="workplaces-title" className="flex flex-col gap-3">
        <h2 id="workplaces-title" className="font-serif text-xl">
          Workplaces
        </h2>
        <div className="grid gap-3 md:grid-cols-2">
          {page.seats.map((seat) => (
            <MachineCard key={seat.id} seat={seat} stage={page.stage} projectName={projectName} canManage={page.canManage} />
          ))}
        </div>
        {machines.length === 0 && !page.error ? <p className="text-sm text-muted-foreground">No machine is connected yet. Add one below.</p> : null}
      </section>

      {page.canManage ? (
        <section aria-labelledby="add-title" className="flex flex-col gap-4 rounded-lg border border-border p-5">
          <h2 id="add-title" className="font-serif text-xl">
            Add a machine
          </h2>
          <ConnectSteps stage={page.stage} portalOrigin={page.portalOrigin} />
        </section>
      ) : (
        <p className="text-sm text-muted-foreground">Only the owner can add or remove machines.</p>
      )}
    </main>
  );
}
