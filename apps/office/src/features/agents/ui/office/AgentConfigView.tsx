import { cn } from "@ugur/core";
import type { AgentConfig } from "../../types";
import { Facts, mono, Section, usd } from "./ConfigParts";
import { AgentProfileSections } from "./AgentProfileSections";
import { OrganizationSection } from "./AgentWorkSections";

/** Every setting of the agent, grouped: model, tools, prompt, limits, storage, guardrails, credentials. */
export function AgentConfigView({ config }: { config: AgentConfig }) {
  const { limits, storage, data, guardrails } = config;
  return (
    <div className="flex flex-col gap-5 pb-6 text-sm">
      <OrganizationSection organization={config.organization} />
      {config.profile ? <AgentProfileSections agentId={config.id} profile={config.profile} /> : null}

      <Section title="Modell">
        <Facts rows={[["Alias", mono(config.model.alias)]]} />
        <ol className="flex flex-col gap-1">
          {config.model.chain.map((target, index) => (
            <li key={`${target.provider}/${target.model}`} className="flex items-baseline gap-2">
              <span className="w-4 text-muted-foreground">{index + 1}.</span>
              <span className="min-w-0 flex-1 break-words">
                {target.providerLabel} · {mono(target.model)}
              </span>
              <span className={cn("shrink-0 text-xs", target.available ? "text-muted-foreground" : "text-destructive")}>
                {target.available ? "bereit" : "nicht verfügbar"}
              </span>
            </li>
          ))}
        </ol>
        <p className="text-xs text-muted-foreground">Reihenfolge der Fallbacks: zuerst das Modell aus den Einstellungen, dann die Rolle. Pro Chat lässt sich ein anderes Modell wählen.</p>
      </Section>

      <Section title={`Werkzeuge (${config.tools.length})`}>
        <ul className="flex flex-col gap-3">
          {config.tools.map((tool) => (
            <li key={tool.name} className="flex flex-col gap-0.5">
              <span className="flex items-center gap-2">
                {mono(tool.name)}
                {tool.requiresApproval ? <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[11px]" title="Ob es Ugurs Freigabe braucht, entscheidet die Autonomie des Projekts.">schreibt</span> : null}
              </span>
              <span className="text-muted-foreground">{tool.description}</span>
              {tool.inputs.length ? (
                <span className="font-mono text-[11px] text-muted-foreground">
                  {tool.inputs.map((input) => `${input.name}${input.required ? "*" : ""}`).join(", ")}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Systemprompt">
        <details>
          <summary className="cursor-pointer text-muted-foreground underline-offset-4 hover:underline">Anzeigen</summary>
          <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-muted p-3 font-mono text-[11px] leading-5">
            {config.prompt}
          </pre>
          <p className="mt-1 text-xs text-muted-foreground">{data.projectNotes} gespeicherte Projekt-Notizen kommen zur Laufzeit dazu.</p>
        </details>
      </Section>

      <Section title="Grenzen">
        <Facts
          rows={[
            ["Schritte je Auftrag", String(limits.maxSteps)],
            ["Externe Aufrufe je Etappe", String(limits.subrequestsPerStage)],
            ["Verlauf ans Modell", `aktueller Lauf vollständig, davor Zusammenfassung und ${limits.historyMessages} Nachrichten`],
            ["Lauf gilt als tot nach", `${limits.staleRunMinutes} min`],
            ["Freigabe läuft ab nach", `${limits.approvalHours} h`],
            ["Tagesbudget", `${usd(limits.dailyBudgetUsd)} (heute ${usd(limits.spentTodayUsd)})`],
          ]}
        />
      </Section>

      <Section title="Speicher und Daten">
        <Facts
          rows={[
            ["Umgebung", storage.environment],
            ["Datenbank", <>D1 {mono(storage.database.name)}, {storage.database.region}, Binding {mono(storage.database.binding)}</>],
            ["Einstellungen", <>KV {mono(storage.config.name)}, Binding {mono(storage.config.binding)}</>],
            ["Dateien", <>R2 {mono(storage.files.name)}, Binding {mono(storage.files.binding)}</>],
            ["Gespräche", storage.conversations],
            ["Projekt", `${storage.project.name} (${storage.project.repo})`],
            ["Threads", String(data.threads)],
            ["Events", `${data.events} (${usd(data.costUsdTotal)} insgesamt)`],
            ["Offene Freigaben", String(data.pendingApprovals)],
          ]}
        />
      </Section>

      <Section title="Schutzregeln">
        <Facts
          rows={[
            ["Arbeitsbranch", mono(guardrails.workBranch)],
            ["Eigene Branches", mono(`${guardrails.agentBranchPrefix}…`)],
            ["Nie schreiben auf", mono(guardrails.neverWritesTo)],
          ]}
        />
        <ul className="flex flex-col gap-1">
          {guardrails.protectedPaths.map((entry) => (
            <li key={entry.path} className="flex flex-col">
              {mono(entry.path)}
              <span className="text-xs text-muted-foreground">{entry.reason}: Freigabe wird rot markiert</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Zugangsdaten (nur ob gesetzt)">
        <ul className="flex flex-col gap-1">
          {config.credentials.map((entry) => (
            <li key={entry.name} className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1">
                {mono(entry.name)}
                <span className="block text-xs text-muted-foreground">{entry.purpose}</span>
              </span>
              <span className={cn("shrink-0 text-xs", entry.set ? "text-muted-foreground" : "text-destructive")}>
                {entry.set ? "gesetzt" : "fehlt"}
              </span>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
