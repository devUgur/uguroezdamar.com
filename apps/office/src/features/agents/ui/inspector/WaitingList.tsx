"use client";

import { useState } from "react";
import { cn } from "@ugur/core";
import { CircleCheckIcon, FileQuestionIcon, GitMergeIcon, LightbulbIcon, MessageSquareReplyIcon, ShieldAlertIcon, ShieldCheckIcon, type LucideIcon } from "lucide-react";
import { Badge, Tooltip, TooltipContent, TooltipTrigger } from "@ugur/ui";
import type { AgentSummary, OfficeScope } from "../../types";
import { useNow } from "../board/useNow";
import { openThread } from "../chat/ThreadLink";
import { AgentAvatar } from "../hud/AgentAvatar";
import { ProjectName } from "../projects/marks";
import { groupTitle, rowButton, rowList } from "./frame";
import { byProject, SOURCE_LABEL, sourcesLine, waitingSince, type OwnerItem, type OwnerTarget } from "./needsOwner";
import type { Selection } from "./selection";

interface WaitingListProps {
  items: OwnerItem[];
  scope: OfficeScope;
  agents: AgentSummary[];
  onSelect: (selection: Selection) => void;
}

/** Shown before "alle zeigen". */
const SHOWN = 6;

function iconOf(item: OwnerItem): LucideIcon {
  if (item.source === "approval") return item.reason.includes("sicherheits") ? ShieldAlertIcon : ShieldCheckIcon;
  if (item.source === "initiative") return LightbulbIcon;
  if (item.source === "answer") return MessageSquareReplyIcon;
  return item.reason.includes("Merge") ? GitMergeIcon : FileQuestionIcon;
}

/** One thing that waits: what kind, what, why, who asks and since when. */
function WaitingRow({ item, agents, now, onOpen }: { item: OwnerItem; agents: AgentSummary[]; now: number | null; onOpen: (target: OwnerTarget) => void }) {
  const Icon = iconOf(item);
  const agent = item.agentId ? agents.find((entry) => entry.id === item.agentId) : undefined;
  const since = waitingSince(item.at, now);
  return (
    <li>
      <button type="button" onClick={() => onOpen(item.target)} className={cn(rowButton, "flex-row items-start gap-3")}>
        <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{SOURCE_LABEL[item.source].one}</span>
            {item.ticketKey ? <span className="font-mono">{item.ticketKey}</span> : null}
            {since ? <span className="ml-auto shrink-0">{since}</span> : null}
          </span>
          <span className="line-clamp-2 text-sm">{item.title}</span>
          <span className="text-xs text-destructive">{item.reason}</span>
          {item.detail ? <span className="line-clamp-2 text-xs text-muted-foreground">{item.detail}</span> : null}
          {item.agentId ? (
            <span className="flex min-w-0 items-center gap-1.5 pt-0.5 text-xs text-muted-foreground">
              {agent ? <AgentAvatar agent={agent} size="sm" className="size-4" /> : null}
              <span className="truncate">von {agent?.name ?? item.agentId}</span>
            </span>
          ) : null}
        </span>
      </button>
    </li>
  );
}

/**
 * What only Ugur can move on, with where each item comes from. On the company level grouped by project, so the
 * project is the first thing seen; inside a project the group heading would only repeat the scope.
 */
export function WaitingList({ items, scope, agents, onSelect }: WaitingListProps) {
  const [all, setAll] = useState(false);
  const now = useNow(items.length > 0, 60_000);
  const open = (target: OwnerTarget) => (target.kind === "thread" ? openThread(target.id) : onSelect(target));
  if (!items.length) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <CircleCheckIcon aria-hidden className="size-4" />
        Nichts wartet auf dich.
      </p>
    );
  }
  const shown = all ? items : items.slice(0, SHOWN);
  const groups = scope ? [{ projectId: scope, items: shown }] : byProject(shown);
  const sources = [...new Set(items.map((item) => item.source))];
  return (
    <section aria-labelledby="inspector-waiting" className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <h3 id="inspector-waiting" className={cn(groupTitle, "flex items-center gap-2")}>
          Wartet auf dich <Badge variant="destructive">{items.length}</Badge>
        </h3>
        <p className="text-xs text-muted-foreground">
          {sources.map((source, index) => (
            <span key={source}>
              {index ? " · " : null}
              <Tooltip>
                <TooltipTrigger asChild>
                  <span tabIndex={0} className="cursor-help underline decoration-dotted underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    {sourcesLine(items.filter((item) => item.source === source))}
                  </span>
                </TooltipTrigger>
                <TooltipContent className="max-w-64">{SOURCE_LABEL[source].hint}</TooltipContent>
              </Tooltip>
            </span>
          ))}
        </p>
      </div>
      {groups.map((group) => (
        <div key={group.projectId ?? "firma"} className="flex flex-col gap-1.5">
          {scope ? null : (
            <p className="flex items-center gap-2 text-xs">
              {group.projectId ? <ProjectName id={group.projectId} className="font-medium" /> : <span className="font-medium">Firma (ohne Projekt)</span>}
              <span className="font-mono text-muted-foreground">{group.items.length}</span>
            </p>
          )}
          <ul className={rowList}>
            {group.items.map((item) => (
              <WaitingRow key={item.key} item={item} agents={agents} now={now} onOpen={open} />
            ))}
          </ul>
        </div>
      ))}
      {items.length > SHOWN ? (
        <button type="button" onClick={() => setAll(!all)} className="self-start rounded-sm text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {all ? "Weniger zeigen" : `Alle ${items.length} zeigen`}
        </button>
      ) : null}
    </section>
  );
}
