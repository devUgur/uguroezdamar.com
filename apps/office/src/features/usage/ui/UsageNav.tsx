"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@ugur/core";
import { scopeOf, withScope } from "@/src/lib/scope";

const VIEWS = [
  { path: "/settings/usage", label: "Überblick", filtered: true },
  { path: "/settings/usage/limits", label: "Limits", filtered: false },
  { path: "/settings/usage/infrastructure", label: "Infrastruktur", filtered: false },
  { path: "/settings/usage/runs", label: "Läufe", filtered: true },
  { path: "/settings/usage/calls", label: "Aufrufe", filtered: true },
] as const;

/** The views of Verbrauch. Where a filter applies, it travels along; the scope travels to every view. */
export function UsageNav() {
  const pathname = usePathname();
  const query = useSearchParams();
  const search = query.toString();
  const scope = scopeOf(query);
  return (
    <nav aria-label="Ansichten" className="-mx-1 flex gap-1 overflow-x-auto border-b border-border/60 px-1 [scrollbar-width:none]">
      {VIEWS.map(({ path, label, filtered }) => {
        const current = pathname === path;
        return (
          <Link
            key={path}
            href={filtered && search ? `${path}?${search}` : withScope(path, scope)}
            aria-current={current ? "page" : undefined}
            className={cn(
              "-mb-px shrink-0 border-b-2 px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              current ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
