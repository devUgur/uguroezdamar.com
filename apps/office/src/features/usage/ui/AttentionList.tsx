import Link from "next/link";
import { InfoIcon, TriangleAlertIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { listBox } from "@/src/ui/parts";
import type { Attention } from "../attention";

/** What needs a look; nothing at all when all is fine. */
export function AttentionList({ items }: { items: Attention[] }) {
  if (!items.length) return null;
  return (
    <ul aria-label="Hinweise" className={listBox}>
      {items.map(({ key, tone, text, href }) => {
        const Icon = tone === "warn" ? TriangleAlertIcon : InfoIcon;
        const line = (
          <>
            <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", tone === "warn" ? "text-destructive" : "text-muted-foreground")} />
            <span className="min-w-0">
              <span className="sr-only">{tone === "warn" ? "Achtung: " : "Hinweis: "}</span>
              {text}
            </span>
          </>
        );
        return (
          <li key={key}>
            {href ? (
              <Link href={href} className="flex items-start gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                {line}
              </Link>
            ) : (
              <p className="flex items-start gap-3 px-4 py-2.5 text-sm">{line}</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
