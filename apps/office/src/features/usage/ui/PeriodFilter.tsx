import Form from "next/form";
import Link from "next/link";
import { DownloadIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { Button, Input } from "@ugur/ui";
import { Foldout } from "@/src/ui/Foldout";
import { Labeled, selectField } from "@/src/ui/parts";
import { filterCount, periodOf, PERIODS, withPeriod } from "../period";
import { usageSearch } from "../queries";
import type { FilterOption, UsageQuery } from "../types";

interface PeriodFilterProps {
  /** The view the filter belongs to. */
  path: string;
  query: UsageQuery;
  agents: FilterOption[];
  now: number;
}

/** Period and filter live in the address, so every view can be kept and shared. */
export function PeriodFilter({ path, query, agents, now }: PeriodFilterProps) {
  const period = periodOf(query, now);
  const filters = filterCount(query);
  // The project is the scope: chosen at the head of the settings, kept here through every filter (structure plan 3.5).
  const select = (name: "agent", label: string, options: FilterOption[]) => (
    <Labeled label={label}>
      <select name={name} defaultValue={query[name] ?? ""} className={selectField}>
        <option value="">alle</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </Labeled>
  );
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Zeitraum" className="flex rounded-lg border border-border/60 bg-card/60 p-0.5">
          {PERIODS.map(({ days, label }) => (
            <Link
              key={days}
              href={`${path}?${withPeriod(query, days, now)}`}
              scroll={false}
              aria-current={period === days ? "true" : undefined}
              className={cn("rounded-md px-3 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", period === days ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}
            >
              {label}
            </Link>
          ))}
        </div>
        <Button asChild variant="outline" size="sm" className="ml-auto">
          <a href={`/usage/export.csv?${usageSearch(query)}`} download>
            <DownloadIcon />
            CSV
          </a>
        </Button>
      </div>
      <Foldout
        className="rounded-lg border border-border/60 bg-card/60"
        summary={
          <span className="text-sm">
            Filter <span className="text-xs text-muted-foreground">{[period === null ? `${query.from ?? "…"} bis ${query.to ?? "heute"}` : "", filters ? `${filters} gesetzt` : "", "Mitarbeiter, Anbieter, Modell, eigener Zeitraum"].find(Boolean)}</span>
          </span>
        }
      >
        <Form action={path} scroll={false} className="flex flex-col gap-3" aria-label="Filter">
          <div className="grid gap-3 @xl:grid-cols-2 @3xl:grid-cols-3">
            <Labeled label="Von">
              <Input type="date" name="from" defaultValue={query.from} className="h-9" />
            </Labeled>
            <Labeled label="Bis">
              <Input type="date" name="to" defaultValue={query.to} className="h-9" />
            </Labeled>
            {select("agent", "Mitarbeiter", agents)}
            {query.project ? <input type="hidden" name="project" value={query.project} /> : null}
            <Labeled label="Anbieter">
              <Input name="provider" defaultValue={query.provider} placeholder="alle" className="h-9" />
            </Labeled>
            <Labeled label="Modell">
              <Input name="model" defaultValue={query.model} placeholder="alle" className="h-9" />
            </Labeled>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm">
              Anwenden
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href={query.project ? `${path}?project=${encodeURIComponent(query.project)}` : path}>Zurücksetzen</Link>
            </Button>
          </div>
        </Form>
      </Foldout>
    </div>
  );
}
