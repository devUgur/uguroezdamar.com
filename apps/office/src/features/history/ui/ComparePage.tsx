import Link from "next/link";
import { ArrowLeftIcon, ArrowLeftRightIcon, ExternalLinkIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { Button } from "@ugur/ui";
import { ago, when } from "@/src/lib/time";
import { Block, listBox, Nothing, Notice, Page, selectField } from "@/src/ui/parts";
import { codeHref, compareHref } from "../tree";
import type { CompareView } from "../types";
import { ChangeList } from "./ChangeList";
import { CodeNav } from "./CodeNav";

const SHA = /^[0-9a-f]{40}$/;
const label = (ref: string) => (SHA.test(ref) ? ref.slice(0, 7) : ref);

/** Two states side by side: which commits `head` has beyond `base`, and what changed in its files. */
export function ComparePage({ view }: { view: CompareView }) {
  const { comparison } = view;
  const options = [...new Set([view.base, view.head, ...view.branches.map((branch) => branch.name)])].filter(Boolean);
  const select = (name: "base" | "head", value: string, text: string) => (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-muted-foreground">{text}</span>
      <select name={name} defaultValue={value} className={cn(selectField, "h-8 w-auto max-w-56 font-mono")}>
        {options.map((option) => (
          <option key={option} value={option}>
            {label(option)}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <Page
      title={`Vergleich · ${view.projectName}`}
      intro="Was ein Branch oder Commit gegenüber einem anderen mitbringt: seine Commits und jede geänderte Zeile."
      actions={
        <Button asChild variant="outline" size="sm">
          <Link href={`/settings/projects/${view.projectId}`}>
            <ArrowLeftIcon />
            Projekt
          </Link>
        </Button>
      }
    >
      <CodeNav projectId={view.projectId} current="compare" repo={view.repo || undefined} />
      {view.repositories.length ? (
        <form method="get" aria-label="Stände wählen" className="flex flex-wrap items-center gap-3">
          {view.repositories.length > 1 ? (
            <select name="repo" defaultValue={view.repo} aria-label="Repository" className={cn(selectField, "h-8 w-auto max-w-72 font-mono")}>
              {view.repositories.map((entry) => (
                <option key={entry.repo} value={entry.repo}>
                  {entry.repo}
                </option>
              ))}
            </select>
          ) : (
            <input type="hidden" name="repo" value={view.repo} />
          )}
          {select("base", view.base, "Basis")}
          {select("head", view.head, "mit")}
          <Button type="submit" size="sm" variant="outline">
            Vergleichen
          </Button>
          {view.base && view.head ? (
            <Button asChild size="sm" variant="ghost">
              <Link href={compareHref(view.projectId, view.repo, view.head, view.base)}>
                <ArrowLeftRightIcon />
                Tauschen
              </Link>
            </Button>
          ) : null}
        </form>
      ) : (
        <Nothing>Das Projekt hat noch kein Repository.</Nothing>
      )}
      {view.error ? <Notice tone="error">{view.error}</Notice> : null}
      {view.base && view.base === view.head ? <Nothing>Beide Seiten sind derselbe Stand. Wähle zwei verschiedene Branches oder Commits.</Nothing> : null}
      {comparison ? (
        <>
          <p className="text-sm">
            <span className="font-mono">{label(comparison.head)}</span> ist {comparison.ahead} {comparison.ahead === 1 ? "Commit" : "Commits"} vor und {comparison.behind} hinter{" "}
            <span className="font-mono">{label(comparison.base)}</span>
            {comparison.files.length ? `, ${comparison.files.length} ${comparison.files.length === 1 ? "Datei" : "Dateien"} geändert` : ""}.
            {comparison.url ? (
              <a href={comparison.url} target="_blank" rel="noreferrer" className="ml-2 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                GitHub
                <ExternalLinkIcon aria-hidden className="size-3" />
              </a>
            ) : null}
          </p>
          {comparison.truncated ? <Notice>GitHub nennt höchstens 250 Commits und 300 Dateien eines Vergleichs; der Rest steht dort.</Notice> : null}
          {comparison.commits.length ? (
            <Block title="Commits" hint="Ältester zuerst, wie sie aufeinander folgen.">
              <ol className={listBox}>
                {comparison.commits.map((commit) => (
                  <li key={commit.sha} className="flex flex-wrap items-center gap-x-3 px-3 py-1.5 text-sm">
                    <span className="min-w-0 flex-1 truncate" title={commit.body || commit.subject}>
                      {commit.subject}
                    </span>
                    <span className="text-xs text-muted-foreground">{commit.login ?? commit.author}</span>
                    <time dateTime={new Date(commit.at * 1000).toISOString()} title={when(commit.at)} className="w-24 text-right text-xs text-muted-foreground">
                      {ago(commit.at)}
                    </time>
                    <Link href={codeHref(view.projectId, { repo: view.repo, ref: commit.sha })} className="font-mono text-xs text-muted-foreground hover:text-foreground" title="Die Dateien in diesem Stand">
                      {commit.sha.slice(0, 7)}
                    </Link>
                  </li>
                ))}
              </ol>
            </Block>
          ) : null}
          {comparison.files.length ? (
            <Block title="Geänderte Dateien">
              <ChangeList files={comparison.files} githubUrl={comparison.url} />
            </Block>
          ) : (
            <Nothing>Keine Datei unterscheidet sich.</Nothing>
          )}
        </>
      ) : null}
    </Page>
  );
}
