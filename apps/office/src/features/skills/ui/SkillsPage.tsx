import Link from "next/link";
import { cn } from "@ugur/core";
import { withScope } from "@/src/lib/scope";
import { Block, Box, Nothing, Notice, Page } from "@/src/ui/parts";
import type { SkillsPageData } from "../types";
import { InstallCard } from "./InstallCard";
import { SkillImport } from "./SkillImport";

const chip =
  "inline-flex h-7 items-center rounded-md px-2.5 text-sm text-muted-foreground transition-colors hover:bg-background/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Whose skills the page shows: everyone's, or what reaches one employee. */
function TeamFilter({
  team,
  agentId,
  scope,
}: Pick<SkillsPageData, "team" | "agentId" | "scope">) {
  const entries = [{ id: null, name: "Alle" }, ...team];
  return (
    <nav
      aria-label="Mitarbeiter"
      className="flex flex-wrap gap-0.5 self-start rounded-lg border border-border/60 bg-muted/60 p-0.5"
    >
      {entries.map((entry) => {
        const current = entry.id === agentId;
        return (
          <Link
            key={entry.id ?? "all"}
            href={withScope(entry.id ? `/settings/skills?agent=${entry.id}` : "/settings/skills", scope)}
            aria-current={current ? "page" : undefined}
            className={cn(
              chip,
              current && "bg-background text-foreground shadow-sm",
            )}
          >
            {entry.name}
          </Link>
        );
      })}
    </nav>
  );
}

/** /settings/skills: skills from outside, installed per employee and project (ADR 0068, O7b), and the built-in ones. */
export function SkillsPage({
  data,
  team,
  projects,
  agentId,
  scope,
  canManage,
  error,
}: SkillsPageData) {
  const installs = data?.installs ?? [];
  const builtin = data?.builtin ?? [];
  const who = agentId
    ? (team.find((member) => member.id === agentId)?.name ?? agentId)
    : null;
  return (
    <Page
      title="Skills"
      intro="Arbeitsanleitungen für die Agenten aus öffentlichen Quellen. Du fügst eine Adresse ein, die Plattform friert den Skill auf einen Commit ein und prüft ihn ohne Modell. Erst wenn du ihn freigibst, gilt er für den Mitarbeiter und das Projekt, die du wählst. Er wird nie von selbst aktualisiert."
    >
      {error ? <Notice tone="error">{error}</Notice> : null}
      {team.length ? <TeamFilter team={team} agentId={agentId} scope={scope} /> : null}

      {canManage ? (
        <Block
          title="Skill hinzufügen"
          hint="Entfernt werden Werkzeugfreigaben (allowed-tools), Hooks, Befehle beim Laden (!`…`) und Skripte. Versteckter Text, Fernausführung und Übernahme-Muster sperren die Installation."
        >
          <SkillImport team={team} projects={projects} agentId={agentId} projectId={scope} />
        </Block>
      ) : (
        <Notice>Installieren und ändern darf nur der Owner.</Notice>
      )}

      <Block
        title={
          who
            ? `Installiert für ${who} (${installs.length})`
            : `Installiert (${installs.length})`
        }
        hint={[who ? "Auch die Skills, die für alle Mitarbeiter gelten." : null, scope ? "Für dieses Projekt und für alle Projekte." : null].filter(Boolean).join(" ") || undefined}
      >
        {installs.length ? (
          <ul className="grid items-start gap-3 @3xl:grid-cols-2">
            {installs.map((install) => (
              <li key={install.id}>
                <InstallCard
                  install={install}
                  team={team}
                  projects={projects}
                  steps={data?.steps ?? []}
                  canManage={canManage}
                />
              </li>
            ))}
          </ul>
        ) : error ? null : (
          <Nothing>
            {who
              ? `Für ${who} ist noch kein Skill installiert.`
              : "Noch kein Skill installiert."}
          </Nothing>
        )}
      </Block>

      <Block
        title={`Eingebaut (${builtin.length})`}
        hint="Gehören zur Plattform und gelten nach Rolle und Schritt. Heißt ein installierter Skill genauso, hat der eingebaute Vorrang."
      >
        {builtin.length ? (
          <Box className="p-0">
            <ul className="flex flex-col divide-y divide-border/60">
              {builtin.map((skill) => (
                <li key={skill.id} className="flex flex-col gap-0.5 px-4 py-3">
                  <span className="flex flex-wrap items-baseline gap-x-3">
                    <span className="font-mono text-sm">{skill.id}</span>
                    {skill.steps.length ? (
                      <span className="text-xs text-muted-foreground">
                        Schritt: {skill.steps.join(", ")}
                      </span>
                    ) : null}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {skill.description}
                  </span>
                </li>
              ))}
            </ul>
          </Box>
        ) : null}
      </Block>
    </Page>
  );
}
