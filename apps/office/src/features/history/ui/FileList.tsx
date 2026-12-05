"use client";

import { useRef, useState } from "react";
import { ChevronRightIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { Spinner } from "@ugur/ui";
import { loadDiff } from "../actions";
import type { ChangedFile, FileDiff } from "../types";
import { DiffView } from "./DiffView";

const STATUS: Record<string, string> = { added: "neu", removed: "gelöscht", modified: "geändert", renamed: "umbenannt", copied: "kopiert", changed: "geändert", unchanged: "unverändert" };

type Loaded = FileDiff | { error: string } | "loading";

interface FileListProps {
  projectId: string;
  sha: string;
  files: ChangedFile[];
  githubUrl: string | null;
}

/** The changed files of a commit; a click shows a file's diff, loaded once. */
export function FileList({ projectId, sha, files, githubUrl }: FileListProps) {
  const [open, setOpen] = useState<string | null>(null);
  const [diffs, setDiffs] = useState<Record<string, Loaded>>({});
  const asked = useRef(new Set<string>());

  const toggle = (file: ChangedFile) => {
    const next = open === file.path ? null : file.path;
    setOpen(next);
    if (!next || !file.hasPatch || asked.current.has(`${sha}:${file.path}`)) return;
    asked.current.add(`${sha}:${file.path}`);
    setDiffs((all) => ({ ...all, [file.path]: "loading" }));
    void loadDiff(projectId, sha, file.path).then((answer) => setDiffs((all) => ({ ...all, [file.path]: answer })));
  };

  return (
    <ul className="flex flex-col divide-y divide-border/60 rounded-lg border border-border/60">
      {files.map((file) => {
        const diff = diffs[file.path];
        const expanded = open === file.path;
        return (
          <li key={file.path} className="flex flex-col">
            <button type="button" aria-expanded={expanded} onClick={() => toggle(file)} className="flex items-center gap-2 px-3 py-1.5 text-left text-xs outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
              <ChevronRightIcon aria-hidden className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", expanded && "rotate-90")} />
              <span className="min-w-0 flex-1 truncate font-mono" title={file.previousPath ? `${file.previousPath} → ${file.path}` : file.path}>
                {file.previousPath ? <span className="text-muted-foreground">{file.previousPath} → </span> : null}
                {file.path}
              </span>
              <span className="shrink-0 text-muted-foreground">{STATUS[file.status] ?? file.status}</span>
              <span className="w-10 shrink-0 text-right font-mono text-room-qa">+{file.additions}</span>
              <span className="w-10 shrink-0 text-right font-mono text-destructive">−{file.deletions}</span>
            </button>
            {expanded ? (
              <div className="px-3 pb-3">
                {!file.hasPatch ? (
                  <p className="text-xs text-muted-foreground">
                    {file.note ?? "Kein Inhalt geändert."}{" "}
                    {githubUrl ? (
                      <a href={githubUrl} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                        Auf GitHub ansehen
                      </a>
                    ) : null}
                  </p>
                ) : diff === "loading" || !diff ? (
                  <Spinner />
                ) : "error" in diff ? (
                  <p role="alert" className="text-xs text-destructive">{diff.error}</p>
                ) : diff.patch ? (
                  <DiffView patch={diff.patch} />
                ) : (
                  <p className="text-xs text-muted-foreground">{diff.note ?? "Kein Diff."}</p>
                )}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
