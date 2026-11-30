"use client";

import { useDeferredValue, useState } from "react";
import { SearchIcon } from "lucide-react";
import { Badge, Input } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { listBox, Nothing } from "@/src/ui/parts";
import { registerProject } from "../actions";
import type { GithubRepository } from "../types";

/** The repositories that are no project yet, with a search over all of them. */
export function RepositoryPicker({ repositories, canManage }: { repositories: GithubRepository[]; canManage: boolean }) {
  const [text, setText] = useState("");
  const wanted = useDeferredValue(text).trim().toLowerCase();
  const open = repositories.filter((repository) => !repository.projectId && !repository.archived);
  const shown = open.filter((repository) => `${repository.fullName} ${repository.description ?? ""}`.toLowerCase().includes(wanted));
  if (!open.length) return <Nothing>Alle sichtbaren Repositories sind schon Projekte.</Nothing>;
  return (
    <div className="flex flex-col gap-3">
      <div className="relative max-w-sm">
        <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" value={text} onChange={(event) => setText(event.target.value)} placeholder={`${open.length} Repositories durchsuchen`} aria-label="Repositories durchsuchen" className="h-9 pl-8" />
      </div>
      {shown.length ? (
        <ul className={`${listBox} max-h-96 overflow-y-auto [scrollbar-width:thin]`}>
          {shown.map((repository) => (
            <li key={repository.fullName} className="flex items-center gap-4 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-sm">
                  <span className="truncate">{repository.fullName}</span>
                  <Badge variant="outline">{repository.private ? "privat" : "öffentlich"}</Badge>
                  {repository.fork ? <span className="text-xs text-muted-foreground">Fork</span> : null}
                </p>
                {repository.description ? <p className="truncate text-xs text-muted-foreground">{repository.description}</p> : null}
              </div>
              {canManage ? (
                <ActionForm action={registerProject} values={{ repo: repository.fullName }}>
                  <Submit variant="outline">Hinzufügen</Submit>
                </ActionForm>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <Nothing>Kein Repository passt zu „{text}“.</Nothing>
      )}
    </div>
  );
}
