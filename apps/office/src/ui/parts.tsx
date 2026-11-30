import type { ReactNode } from "react";
import { cn } from "@ugur/core";

/** Native selects beside the inputs of @ugur/ui: plain form fields. */
export const selectField =
  "h-9 w-full min-w-0 rounded-md border border-input bg-background/60 px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";
export const textLink = "underline underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
export const listBox = "flex flex-col divide-y divide-border/60 overflow-hidden rounded-lg border border-border/60 bg-card/60";

interface PageProps {
  title: string;
  /** One or two sentences: what one does here. */
  intro?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}

/** One page of the settings. */
export function Page({ title, intro, actions, children }: PageProps) {
  return (
    <main className="mx-auto flex w-full max-w-5xl min-w-0 flex-col gap-8">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="flex max-w-2xl min-w-0 flex-col gap-1.5">
          <h1 className="font-serif text-2xl break-words">{title}</h1>
          {intro ? <p className="text-sm text-muted-foreground">{intro}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </header>
      {children}
    </main>
  );
}

interface BlockProps {
  title: string;
  hint?: ReactNode;
  /** Right of the title. */
  aside?: ReactNode;
  children: ReactNode;
}

/** A titled part of a page. */
export function Block({ title, hint, aside, children }: BlockProps) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="flex max-w-2xl flex-col gap-0.5">
          <h2 className="font-sans text-sm font-semibold tracking-normal">{title}</h2>
          {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function Box({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("rounded-lg border border-border/60 bg-card/60 p-4", className)}>{children}</div>;
}

/** A label over its field. */
export function Labeled({ label, hint, className, children }: { label: string; hint?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <label className={cn("flex min-w-0 flex-col gap-1.5 text-sm", className)}>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
      {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

/** Something the page has to say: what did not work, or what came back from elsewhere. */
export function Notice({ tone = "info", children }: { tone?: "info" | "error"; children: ReactNode }) {
  return (
    <p role={tone === "error" ? "alert" : "status"} className={cn("rounded-lg border p-3 text-sm", tone === "error" ? "border-destructive/40 bg-destructive/10" : "border-border/60 bg-muted/60")}>
      {children}
    </p>
  );
}

export function Stat({ label, value, hint, alert = false }: { label: string; value: ReactNode; hint?: ReactNode; alert?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-lg border border-border/60 bg-card/60 p-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className={cn("truncate font-mono text-lg", alert && "text-destructive")}>{value}</span>
      {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </div>
  );
}

/** How much of a limit is used. */
export function Meter({ label, share, warn = false }: { label: string; share: number; warn?: boolean }) {
  return (
    <progress
      value={Math.min(100, Math.round(share * 100))}
      max={100}
      aria-label={label}
      className={cn(
        "h-1.5 w-full overflow-hidden rounded-full [&::-moz-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:rounded-full",
        warn ? "[&::-moz-progress-bar]:bg-destructive [&::-webkit-progress-value]:bg-destructive" : "[&::-moz-progress-bar]:bg-primary [&::-webkit-progress-value]:bg-primary",
      )}
    />
  );
}

export function Dot({ tone }: { tone: "good" | "quiet" | "bad" }) {
  return <span aria-hidden className={cn("size-2 shrink-0 rounded-full", tone === "good" ? "bg-room-qa" : tone === "bad" ? "bg-destructive" : "bg-muted-foreground/40")} />;
}

export function Nothing({ children }: { children: ReactNode }) {
  return <p className="rounded-lg border border-dashed border-border/60 p-4 text-sm text-muted-foreground">{children}</p>;
}

interface Column {
  label: string;
  right?: boolean;
}

/** A table that scrolls in itself. */
export function Table({ caption, columns, children }: { caption: string; columns: Column[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border/60 bg-card/60 [scrollbar-width:thin]">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="text-left text-xs text-muted-foreground">
          <tr>
            {columns.map((column) => (
              <th key={column.label} scope="col" className={cn("px-3 py-2 font-medium whitespace-nowrap", column.right && "text-right")}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&_td]:border-t [&_td]:border-border/60 [&_td]:px-3 [&_td]:py-2 [&_td]:align-top">{children}</tbody>
      </table>
    </div>
  );
}
