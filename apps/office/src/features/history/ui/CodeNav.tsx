import Link from "next/link";
import { FileCodeIcon, GitCommitHorizontalIcon, GitCompareArrowsIcon } from "lucide-react";
import { cn } from "@ugur/core";

export type CodeSection = "files" | "history" | "compare";

interface CodeNavProps {
  projectId: string;
  current: CodeSection;
  /** The repository shown; the mirror's history holds only the primary one. */
  repo?: string;
}

const SECTIONS: { key: CodeSection; label: string; icon: typeof FileCodeIcon; href: (projectId: string, repo?: string) => string }[] = [
  { key: "files", label: "Dateien", icon: FileCodeIcon, href: (projectId, repo) => `/settings/projects/${projectId}/code${repo ? `?${new URLSearchParams({ repo })}` : ""}` },
  { key: "history", label: "Verlauf", icon: GitCommitHorizontalIcon, href: (projectId) => `/settings/projects/${projectId}/history` },
  { key: "compare", label: "Vergleich", icon: GitCompareArrowsIcon, href: (projectId, repo) => `/settings/projects/${projectId}/code/compare${repo ? `?${new URLSearchParams({ repo })}` : ""}` },
];

/** The three views of a project's code: files, the commit graph, and the difference between two states. */
export function CodeNav({ projectId, current, repo }: CodeNavProps) {
  return (
    <nav aria-label="Code" className="flex gap-1 border-b border-border/60">
      {SECTIONS.map(({ key, label, icon: Icon, href }) => (
        <Link
          key={key}
          href={href(projectId, repo)}
          aria-current={key === current ? "page" : undefined}
          className={cn(
            "-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
            key === current ? "border-foreground text-foreground" : "border-transparent",
          )}
        >
          <Icon aria-hidden className="size-4" />
          {label}
        </Link>
      ))}
    </nav>
  );
}
