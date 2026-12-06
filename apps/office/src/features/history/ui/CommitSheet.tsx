"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLinkIcon } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, Spinner } from "@ugur/ui";
import { loadCommit } from "../actions";
import { short } from "@/src/lib/time";
import type { CommitDetail, HistoryCommit } from "../types";
import { CommitFacts } from "./CommitFacts";
import { FileList } from "./FileList";

interface CommitSheetProps {
  projectId: string;
  commit: HistoryCommit | null;
  open: boolean;
  integration: string;
  onClose: () => void;
  onPick: (sha: string) => void;
  known: (sha: string) => boolean;
}

type Loaded = CommitDetail | { error: string };

/** The side panel of one commit. It stays open while one moves through the list (click, j and k). */
export function CommitSheet({ projectId, commit, open, integration, onClose, onPick, known }: CommitSheetProps) {
  const [details, setDetails] = useState<Record<string, Loaded>>({});
  const asked = useRef(new Set<string>());
  const sha = commit?.sha ?? null;

  useEffect(() => {
    if (!open || !sha || asked.current.has(sha)) return;
    asked.current.add(sha);
    void loadCommit(projectId, sha).then((answer) => setDetails((all) => ({ ...all, [sha]: answer })));
  }, [open, sha, projectId]);

  const loaded = sha ? details[sha] : undefined;
  const detail = loaded && !("error" in loaded) ? loaded : null;
  return (
    <Sheet open={open && Boolean(commit)} onOpenChange={(next) => (next ? undefined : onClose())} modal={false}>
      <SheetContent side="right" onInteractOutside={(event) => event.preventDefault()} onOpenAutoFocus={(event) => event.preventDefault()} className="w-full gap-0 overflow-y-auto sm:max-w-xl">
        {commit ? (
          <>
            <SheetHeader className="pr-10">
              <SheetTitle className="font-sans text-base break-words">{commit.subject}</SheetTitle>
              <SheetDescription className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs">
                {short(commit.sha)}
                {detail?.url ? (
                  <a href={detail.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-sans underline underline-offset-4">
                    Auf GitHub
                    <ExternalLinkIcon aria-hidden className="size-3" />
                  </a>
                ) : null}
              </SheetDescription>
            </SheetHeader>
            <div className="flex flex-col gap-6 px-4 pb-6">
              <CommitFacts commit={commit} detail={detail} integration={integration} onPick={onPick} known={known} />
              <section aria-label="Dateien" className="flex flex-col gap-1.5">
                <h3 className="flex items-baseline gap-2 text-xs font-semibold">
                  Dateien
                  {detail?.files ? (
                    <span className="font-mono font-normal text-muted-foreground">
                      {detail.files.list.length} · <span className="text-room-qa">+{detail.files.additions}</span> <span className="text-destructive">−{detail.files.deletions}</span>
                    </span>
                  ) : null}
                </h3>
                {!loaded ? (
                  <Spinner />
                ) : "error" in loaded ? (
                  <p role="alert" className="text-xs text-destructive">{loaded.error}</p>
                ) : loaded.files ? (
                  <>
                    <FileList key={commit.sha} projectId={projectId} sha={commit.sha} files={loaded.files.list} githubUrl={loaded.url} />
                    {loaded.files.truncated ? <p className="text-xs text-muted-foreground">GitHub zeigt höchstens 300 Dateien; der Rest steht auf GitHub.</p> : null}
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">{loaded.filesError ?? "Keine Dateien."}</p>
                )}
              </section>
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
