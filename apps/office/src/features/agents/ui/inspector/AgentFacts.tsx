"use client";

import { useEffect, useState } from "react";
import { Skeleton } from "@ugur/ui";
import { loadAgentConfig } from "../../actions";
import type { AgentConfig } from "../../types";
import { AgentConfigView } from "../office/AgentConfigView";
import { AgentSettingsPanel } from "../office/AgentSettingsPanel";
import { WorkSection } from "../office/AgentWorkSections";

interface AgentFactsProps {
  /** The agent whose configuration is shown; for every developer at every seat it is "developer". */
  agentId: string;
  tab: "profile" | "work" | "settings";
}

/** The tabs that read an agent's configuration; it is loaded once and again after a change of the settings. */
export function AgentFacts({ agentId, tab }: AgentFactsProps) {
  const [config, setConfig] = useState<AgentConfig | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    loadAgentConfig(agentId).then(
      (loaded) => !cancelled && setConfig(loaded),
      (error: unknown) => !cancelled && setFailed(error instanceof Error ? error.message : "Konfiguration konnte nicht geladen werden."),
    );
    return () => {
      cancelled = true;
    };
  }, [agentId, reload]);

  if (tab === "settings") return <AgentSettingsPanel agentId={agentId} onSaved={() => setReload((count) => count + 1)} />;
  if (!config) return failed ? <p className="text-sm text-destructive">{failed}</p> : <FactsLoading />;
  return tab === "work" ? <WorkSection work={config.work} /> : <AgentConfigView config={config} />;
}

function FactsLoading() {
  return (
    <div role="status" aria-label="Wird geladen" className="flex flex-col gap-3">
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-20" />
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-28" />
    </div>
  );
}
