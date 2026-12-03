"use client";

import { useState } from "react";
import { cn } from "@ugur/core";
import type { OfficeDesign } from "../../types";

interface DesignPreviewProps {
  design: OfficeDesign;
}

const tabClass = "rounded-md border border-border px-2 py-1 text-xs hover:bg-accent";

/**
 * The Designer's draft (orchestration plan O4): each wireframe in a sandbox, then its text, which runs long. `sandbox=""` gives the
 * document no scripts, no forms, no navigation and an origin of its own; the API already refuses wireframes with a
 * script, this keeps one that slipped through harmless.
 */
export function DesignPreview({ design }: DesignPreviewProps) {
  const [chosen, setChosen] = useState(design.screens[0]?.name ?? null);
  const [narrow, setNarrow] = useState(false);
  const screen = design.screens.find((entry) => entry.name === chosen) ?? design.screens[0] ?? null;

  return (
    <section aria-label="Entwurf" className="flex flex-col gap-3">
      {screen ? (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-1">
            <nav aria-label="Bildschirme" className="flex flex-wrap gap-1">
              {design.screens.map((entry) => (
                <button key={entry.name} type="button" aria-pressed={entry.name === screen.name} onClick={() => setChosen(entry.name)} className={cn(tabClass, entry.name === screen.name && "bg-accent font-medium")}>
                  {entry.name}
                </button>
              ))}
            </nav>
            <button type="button" aria-pressed={narrow} onClick={() => setNarrow((value) => !value)} className={cn(tabClass, "ml-auto", narrow && "bg-accent font-medium")}>
              Schmal
            </button>
          </div>
          <div className="overflow-hidden rounded-lg border border-border bg-muted p-2">
            <iframe
              key={screen.name}
              title={`Wireframe ${screen.name}`}
              sandbox=""
              referrerPolicy="no-referrer"
              srcDoc={screen.html}
              className={cn("mx-auto block h-96 rounded-md border border-border bg-background", narrow ? "w-full max-w-sm" : "w-full")}
            />
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Noch kein Wireframe.</p>
      )}
      {design.text ? <article className="whitespace-pre-line break-words rounded-lg border border-border bg-card p-4 text-sm leading-relaxed">{design.text}</article> : null}
      {design.pullRequest ? (
        <p className="text-xs text-muted-foreground">
          Freigegeben:{" "}
          <a href={design.pullRequest} target="_blank" rel="noreferrer" className="underline underline-offset-2">
            {design.path}
          </a>
        </p>
      ) : null}
    </section>
  );
}
