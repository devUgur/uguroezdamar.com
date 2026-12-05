"use client";

import { useDeferredValue, useState } from "react";
import Link from "next/link";
import { SearchIcon } from "lucide-react";
import { Badge, Input, ToggleGroup, ToggleGroupItem } from "@ugur/ui";
import type { FormAction } from "@/src/lib/action";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Dot, listBox, Nothing } from "@/src/ui/parts";
import type { GithubRepository } from "../types";

const SHOWN = { open: "Frei", connected: "Verbunden", all: "Alle" } as const;
type Shown = keyof typeof SHOWN;

/** The platform's own project can't be removed (apps/api/src/projects/repositories.ts). */
const PLATFORM = "uguroezdamar";

interface RepositoryListProps {
  repositories: GithubRepository[];
  canManage: boolean;
  onAdd: FormAction;
  onRemove: FormAction;
}

function belongs(repository: GithubRepository, shown: Shown): boolean {
  if (shown === "connected") return Boolean(repository.projectId);
  return shown === "open" ? !repository.projectId && !repository.archived : true;
}

/** Every repository the connection sees: which ones are projects, and the button to change that. */
export function RepositoryList({ repositories, canManage, onAdd, onRemove }: RepositoryListProps) {
  const [shown, setShown] = useState<Shown>("open");
  const [text, setText] = useState("");
  const wanted = useDeferredValue(text).trim().toLowerCase();
  const visible = repositories.filter((repository) => belongs(repository, shown) && `${repository.fullName} ${repository.description ?? ""}`.toLowerCase().includes(wanted));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup type="single" size="sm" value={shown} onValueChange={(value) => value && setShown(value as Shown)} aria-label="Welche Repositories">
          {Object.entries(SHOWN).map(([value, label]) => (
            <ToggleGroupItem key={value} value={value} className="gap-1.5 rounded-md px-2.5">
              {label}
              <span className="font-mono text-xs text-muted-foreground">{repositories.filter((repository) => belongs(repository, value as Shown)).length}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="relative ml-auto min-w-40 flex-1 @2xl:max-w-72">
          <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" value={text} onChange={(event) => setText(event.target.value)} placeholder="Repositories durchsuchen" aria-label="Repositories durchsuchen" className="h-8 pl-8" />
        </div>
      </div>
      {visible.length ? (
        <ul className={`${listBox} max-h-112 overflow-y-auto [scrollbar-width:thin]`}>
          {visible.map((repository) => (
            <li key={repository.fullName} className="flex items-center gap-4 px-4 py-2.5">
              <Dot tone={repository.projectId ? "good" : "quiet"} />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-sm">
                  {repository.projectId ? (
                    <Link href={`/settings/projects/${repository.projectId}`} prefetch={false} className="truncate underline-offset-4 hover:underline">
                      {repository.fullName}
                    </Link>
                  ) : (
                    <span className="truncate">{repository.fullName}</span>
                  )}
                  <Badge variant="outline">{repository.private ? "privat" : "öffentlich"}</Badge>
                  {repository.fork ? <span className="text-xs text-muted-foreground">Fork</span> : null}
                  {repository.archived ? <span className="text-xs text-muted-foreground">archiviert</span> : null}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  <span className="font-mono">{repository.defaultBranch}</span>
                  {repository.description ? ` · ${repository.description}` : null}
                </p>
              </div>
              {!canManage ? null : !repository.projectId ? (
                repository.archived ? null : (
                  <ActionForm action={onAdd} values={{ repo: repository.fullName }}>
                    <Submit variant="outline">Verbinden</Submit>
                  </ActionForm>
                )
              ) : repository.projectId === PLATFORM ? null : (
                <ActionForm action={onRemove} values={{ projectId: repository.projectId }}>
                  <Submit variant="ghost" confirm="Wirklich entfernen?">
                    Entfernen
                  </Submit>
                </ActionForm>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <Nothing>{wanted ? `Kein Repository passt zu „${text}“.` : shown === "open" ? "Alle sichtbaren Repositories sind schon Projekte." : "Noch keines."}</Nothing>
      )}
    </div>
  );
}
