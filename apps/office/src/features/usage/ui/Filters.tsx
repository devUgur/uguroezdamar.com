import Form from "next/form";
import Link from "next/link";
import { DownloadIcon } from "lucide-react";
import { Button, Input } from "@ugur/ui";
import { Box, Labeled, selectField } from "@/src/ui/parts";
import type { FilterOption, UsageGroup, UsageQuery } from "../types";

interface FiltersProps {
  query: UsageQuery;
  projects: FilterOption[];
  agents: FilterOption[];
  providers: UsageGroup[];
  exportHref: string;
}

/** The filter lives in the address, so every view can be kept and shared. */
export function Filters({ query, projects, agents, providers, exportHref }: FiltersProps) {
  const select = (name: "project" | "agent" | "provider", label: string, options: FilterOption[]) => (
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
    <Box>
      <Form action="/settings/usage" scroll={false} className="flex flex-col gap-3" aria-label="Zeitraum und Filter">
        <div className="grid gap-3 @xl:grid-cols-2 @3xl:grid-cols-3">
          <Labeled label="Von">
            <Input type="date" name="from" defaultValue={query.from} className="h-9" />
          </Labeled>
          <Labeled label="Bis">
            <Input type="date" name="to" defaultValue={query.to} className="h-9" />
          </Labeled>
          <Labeled label="Modell">
            <Input name="model" defaultValue={query.model} placeholder="alle" className="h-9" />
          </Labeled>
          {select("project", "Projekt", projects)}
          {select("agent", "Mitarbeiter", agents)}
          {select(
            "provider",
            "Anbieter",
            providers.map((provider) => ({ id: provider.key ?? "", label: provider.label ?? provider.key ?? "ohne" })),
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm">
            Anwenden
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link href="/settings/usage">Zurücksetzen</Link>
          </Button>
          <Button asChild variant="outline" size="sm" className="ml-auto">
            <a href={exportHref} download>
              <DownloadIcon />
              CSV
            </a>
          </Button>
        </div>
      </Form>
    </Box>
  );
}
