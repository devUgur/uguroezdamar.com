import Link from "next/link";
import { Button } from "@ugur/ui";
import { decideLink } from "../actions";
import type { LinkPage } from "../queries";

interface LinkRequestViewProps {
  page: LinkPage;
  /** Result of the decision, from the URL. */
  notice?: string;
  actionError?: string;
}

const field = "rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function Back() {
  return (
    <Button asChild variant="secondary">
      <Link href="/settings/machines">Back to Machines</Link>
    </Button>
  );
}

/** /settings/machines/link: a machine asks to be connected; the owner compares the code and approves or denies. */
export function LinkRequestView({ page, notice, actionError }: LinkRequestViewProps) {
  const { request } = page;
  const problem = actionError ?? page.error ?? (page.canManage ? null : "Only the owner can connect machines.");
  const open = request?.status === "pending";

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-xl flex-col gap-6 px-5 py-10">
      <header className="flex flex-col gap-2">
        <p className="font-mono text-xs uppercase tracking-wide text-muted-foreground">Settings · Machines</p>
        <h1 className="font-serif text-3xl">Connect this machine?</h1>
      </header>

      {notice ? <p role="status" className="rounded-md border border-border bg-muted p-3 text-sm">{notice}</p> : null}
      {problem ? <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">{problem}</p> : null}

      {request ? (
        <section aria-label="Request" className="flex flex-col gap-4 rounded-lg border border-border p-5">
          <div className="flex flex-col gap-1">
            <span className="text-xs uppercase tracking-wide text-muted-foreground">Code</span>
            <span className="font-mono text-3xl tracking-widest">{request.userCode}</span>
            <span className="max-w-prose text-sm text-muted-foreground">
              It must be the same code as in the terminal of the machine. If it is not, or you did not start this, deny it.
            </span>
          </div>
          <p className="text-sm">
            <span className="text-muted-foreground">The machine calls itself</span> <span className="font-medium">{request.name}</span>
            {request.platform ? <span className="text-muted-foreground"> ({request.platform})</span> : null}
            <span className="text-muted-foreground">. After approval it gets your tickets to implement, with the source code of the projects you allow.</span>
          </p>

          {open ? (
            <form action={decideLink} className="flex flex-col gap-4">
              <input type="hidden" name="userCode" value={request.userCode} />
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-sm">
                  <span className="font-medium">Name</span>
                  <input name="name" defaultValue={request.name} required minLength={1} maxLength={60} autoComplete="off" className={field} />
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  <span className="font-medium">Works for</span>
                  <select name="projectId" defaultValue="" className={field}>
                    <option value="">All projects</option>
                    {page.projects.map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" name="decision" value="approve">
                  Approve
                </Button>
                <Button type="submit" name="decision" value="deny" variant="secondary">
                  Deny
                </Button>
              </div>
            </form>
          ) : (
            <p className="text-sm text-muted-foreground">
              {request.status === "approved" || request.status === "collected"
                ? "Approved. The machine connects by itself; you can close this page."
                : request.status === "denied"
                  ? "Denied. Nothing was connected."
                  : "This request ran out after ten minutes. Start the connection again on the machine."}
            </p>
          )}
        </section>
      ) : null}

      <div>
        <Back />
      </div>
    </main>
  );
}
