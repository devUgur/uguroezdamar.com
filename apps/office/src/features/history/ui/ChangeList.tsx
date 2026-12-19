import { ChevronRightIcon } from "lucide-react";
import type { ComparedFile } from "../types";
import { DiffView } from "./DiffView";

const STATUS: Record<string, string> = { added: "neu", removed: "gelöscht", modified: "geändert", renamed: "umbenannt", copied: "kopiert", changed: "geändert", unchanged: "unverändert" };

/** The changed files of a comparison; each opens its diff (native details: no script, keyboard and screen reader work). */
export function ChangeList({ files, githubUrl }: { files: ComparedFile[]; githubUrl: string | null }) {
  return (
    <ul className="flex flex-col divide-y divide-border/60 rounded-lg border border-border/60">
      {files.map((file) => (
        <li key={file.path} id={encodeURIComponent(file.path)} className="scroll-mt-6">
          <details className="group" open={files.length <= 3}>
            <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-1.5 text-xs outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [&::-webkit-details-marker]:hidden">
              <ChevronRightIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
              <span className="min-w-0 flex-1 truncate font-mono" title={file.previousPath ? `${file.previousPath} → ${file.path}` : file.path}>
                {file.previousPath ? <span className="text-muted-foreground">{file.previousPath} → </span> : null}
                {file.path}
              </span>
              <span className="shrink-0 text-muted-foreground">{STATUS[file.status] ?? file.status}</span>
              <span className="w-10 shrink-0 text-right font-mono text-room-qa">+{file.additions}</span>
              <span className="w-10 shrink-0 text-right font-mono text-destructive">−{file.deletions}</span>
            </summary>
            <div className="px-3 pb-3">
              {file.patch ? (
                <DiffView patch={file.patch} />
              ) : (
                <p className="text-xs text-muted-foreground">
                  {file.note ?? "Kein Inhalt geändert."}{" "}
                  {githubUrl ? (
                    <a href={githubUrl} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                      Auf GitHub ansehen
                    </a>
                  ) : null}
                </p>
              )}
            </div>
          </details>
        </li>
      ))}
    </ul>
  );
}
