import Link from "next/link";
import { ArrowLeftIcon } from "lucide-react";
import { Button } from "@ugur/ui";
import { Block, Nothing, Notice, Page } from "@/src/ui/parts";
import { codeHref, crumbs, isFolder } from "../tree";
import type { CodeView } from "../types";
import { CodeNav } from "./CodeNav";
import { FileHistory } from "./FileHistory";
import { FileTree } from "./FileTree";
import { FileView } from "./FileView";
import { FolderView } from "./FolderView";
import { RefPicker } from "./RefPicker";

/** /settings/projects/[id]/code: the files of a project's repositories, read live from GitHub. */
export function CodePage({ view }: { view: CodeView }) {
  const { location, tree } = view;
  const folder = tree ? isFolder(tree.entries, location.path) : true;
  return (
    <Page
      title={`Code · ${view.projectName}`}
      intro="Die Dateien jedes Repositorys des Projekts, in jedem Branch und jedem Commit, mit dem Verlauf jeder Datei."
      actions={
        <Button asChild variant="outline" size="sm">
          <Link href={`/settings/projects/${view.projectId}`}>
            <ArrowLeftIcon />
            Projekt
          </Link>
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <CodeNav projectId={view.projectId} current="files" repo={location.repo || undefined} />
        {view.repositories.length ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <RefPicker projectId={view.projectId} repositories={view.repositories} branches={view.branches} repo={location.repo} ref={location.ref} path={location.path} />
            {tree ? (
              <Link href={codeHref(view.projectId, { repo: location.repo, ref: tree.sha, path: location.path })} className="font-mono text-xs text-muted-foreground hover:text-foreground" title="Fester Link auf diesen Stand">
                {tree.sha.slice(0, 7)}
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
      {view.error ? <Notice tone="error">{view.error}</Notice> : null}
      {!view.repositories.length ? (
        <Nothing>Das Projekt hat noch kein Repository. Unter „Repositorys“ im Projekt lässt sich eines verbinden.</Nothing>
      ) : tree ? (
        <div className="grid min-w-0 gap-4 md:grid-cols-[16rem_minmax(0,1fr)]">
          <FileTree projectId={view.projectId} repo={location.repo} ref={location.ref} entries={tree.entries} current={location.path} />
          <div className="flex min-w-0 flex-col gap-4">
            <nav aria-label="Pfad" className="flex flex-wrap items-center gap-1 font-mono text-sm">
              <Link href={codeHref(view.projectId, { repo: location.repo, ref: location.ref })} className="hover:underline">
                {location.repo.split("/").at(-1)}
              </Link>
              {crumbs(location.path).map((crumb) => (
                <span key={crumb.path} className="flex items-center gap-1">
                  <span aria-hidden className="text-muted-foreground">/</span>
                  <Link href={codeHref(view.projectId, { repo: location.repo, ref: location.ref, path: crumb.path })} aria-current={crumb.path === location.path ? "page" : undefined} className="hover:underline">
                    {crumb.name}
                  </Link>
                </span>
              ))}
            </nav>
            {tree.truncated ? <Notice>Das Repository ist sehr groß: GitHub liefert nicht alle Dateien, der Baum ist unvollständig.</Notice> : null}
            {folder ? <FolderView projectId={view.projectId} location={location} entries={tree.entries} /> : null}
            {view.blob ? <FileView blob={view.blob} /> : null}
            {!folder && view.history ? (
              <Block title="Verlauf dieser Datei" hint={`Wer sie wann geändert hat, in ${location.ref}.`}>
                <FileHistory projectId={view.projectId} repo={location.repo} path={location.path} history={view.history} />
              </Block>
            ) : null}
          </div>
        </div>
      ) : null}
    </Page>
  );
}
