"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { cn } from "@ugur/core";
import { Spinner } from "@ugur/ui";
import { selectField } from "@/src/ui/parts";
import { codeHref } from "../tree";
import type { CodeBranch, CodeRepository } from "../types";

interface RefPickerProps {
  projectId: string;
  repositories: CodeRepository[];
  branches: CodeBranch[];
  repo: string;
  ref: string;
  /** Kept when only the branch changes: the same file in another state. */
  path: string;
}

const SHA = /^[0-9a-f]{40}$/;

/** Which repository and which branch the files are shown of; a choice is a new address. */
export function RefPicker({ projectId, repositories, branches, repo, ref, path }: RefPickerProps) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (href: string) => start(() => router.push(href));
  const known = branches.some((branch) => branch.name === ref);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {repositories.length > 1 ? (
        <select
          aria-label="Repository"
          value={repo}
          onChange={(event) => {
            const next = repositories.find((entry) => entry.repo === event.target.value);
            if (next) go(codeHref(projectId, { repo: next.repo, ref: next.defaultBranch }));
          }}
          className={cn(selectField, "h-8 w-auto max-w-72 font-mono")}
        >
          {repositories.map((entry) => (
            <option key={entry.repo} value={entry.repo}>
              {entry.repo}
              {entry.primary ? " (Haupt)" : entry.role ? ` (${entry.role})` : ""}
            </option>
          ))}
        </select>
      ) : (
        <span className="font-mono text-sm">{repo}</span>
      )}
      <select aria-label="Branch" value={ref} onChange={(event) => go(codeHref(projectId, { repo, ref: event.target.value, path }))} className={cn(selectField, "h-8 w-auto max-w-64 font-mono")}>
        {known ? null : <option value={ref}>{SHA.test(ref) ? ref.slice(0, 7) : ref}</option>}
        {branches.map((branch) => (
          <option key={branch.name} value={branch.name}>
            {branch.name}
          </option>
        ))}
      </select>
      {pending ? <Spinner /> : null}
    </div>
  );
}
