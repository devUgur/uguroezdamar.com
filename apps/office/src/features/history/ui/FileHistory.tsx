import Link from "next/link";
import { ago, when } from "@/src/lib/time";
import { listBox } from "@/src/ui/parts";
import { codeHref, compareHref } from "../tree";
import type { CodeHistory } from "../types";

interface FileHistoryProps {
  projectId: string;
  repo: string;
  path: string;
  history: CodeHistory;
}

/** The commits that changed one file, newest first: each opens the change, or the file as it was then. */
export function FileHistory({ projectId, repo, path, history }: FileHistoryProps) {
  if (!history.commits.length) return <p className="text-sm text-muted-foreground">Keine Commits zu dieser Datei.</p>;
  return (
    <ol className={listBox} aria-label={`Verlauf von ${path}`}>
      {history.commits.map((commit) => {
        const parent = commit.parents[0];
        return (
          <li key={commit.sha} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-1.5 text-sm">
            <span className="min-w-0 flex-1 truncate" title={commit.body || commit.subject}>
              {commit.subject}
            </span>
            <span className="text-xs text-muted-foreground">{commit.login ?? commit.author}</span>
            <time dateTime={new Date(commit.at * 1000).toISOString()} title={when(commit.at)} className="w-24 text-right text-xs text-muted-foreground">
              {ago(commit.at)}
            </time>
            <span className="flex gap-2 text-xs">
              {parent ? (
                <Link href={`${compareHref(projectId, repo, parent, commit.sha)}#${encodeURIComponent(path)}`} className="underline underline-offset-4 hover:text-foreground">
                  Änderung
                </Link>
              ) : null}
              <Link href={codeHref(projectId, { repo, ref: commit.sha, path })} className="font-mono text-muted-foreground hover:text-foreground" title="Die Datei in diesem Stand">
                {commit.sha.slice(0, 7)}
              </Link>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
