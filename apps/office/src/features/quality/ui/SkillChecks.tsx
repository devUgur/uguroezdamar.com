import { cn } from "@ugur/core";
import { Block, Nothing, Table } from "@/src/ui/parts";
import type { Regression } from "../types";
import { skillCheckWords } from "./skillCheckWords";

/**
 * The skill check on the quality page (efficiency plan E16): for every skill a round left out, the same cases with
 * the skill and without it. It says what the rounds show and what they cannot show; it starts nothing.
 */
export function SkillChecks({ regression, project }: { regression: Regression; project: (id: string) => string }) {
  if (!regression.skills) return null;
  const checks = regression.skillChecks ?? [];
  const measured = new Set(checks.filter((check) => !check.stale).map((check) => check.skill));
  const open = regression.skills.filter((skill) => !measured.has(skill.id));
  return (
    <Block
      title={`Skill-Prüfung (${measured.size} von ${regression.skills.length} gemessen)`}
      hint="Was ein Skill wert ist: dieselben Aufgaben einmal mit ihm und einmal ohne ihn. Starte dazu oben eine Runde mit allen Skills und eine mit „Ohne Skill“. Verglichen werden nur Aufgaben, die in beiden Runden entschieden sind. Bei wenigen Aufgaben ist ein Unterschied ein Hinweis, kein Beweis. Nach einer Änderung am Skill oder einem Modellwechsel gilt die Messung nicht mehr."
    >
      {checks.length ? (
        <Table caption="Skills mit und ohne" columns={[{ label: "Skill" }, { label: "Projekt" }, { label: "Aufgaben", right: true }, { label: "Im ersten Anlauf" }, { label: "Am Ende" }, { label: "Tokens je Aufgabe" }, { label: "Gelesen", right: true }, { label: "Befund" }]}>
          {checks.map((check) => {
            const words = skillCheckWords(check);
            return (
              <tr key={`${check.projectId}:${check.skill}`}>
                <td className="font-mono text-xs">{check.skill}</td>
                <td>{project(check.projectId)}</td>
                <td className="text-right tabular-nums">{check.cases}</td>
                <td className="tabular-nums">{words.firstPass}</td>
                <td className="tabular-nums">{words.finalPass}</td>
                <td className="tabular-nums">{words.tokens}</td>
                <td className="text-right tabular-nums">{check.reads}</td>
                <td className={cn(words.alert && "text-destructive")}>
                  {words.verdict}
                  {words.limits.length ? <span className="block text-xs text-muted-foreground">{words.limits.join(" ")}</span> : null}
                </td>
              </tr>
            );
          })}
        </Table>
      ) : (
        <Nothing>Noch kein Skill gemessen: Es fehlt eine Runde ohne einen Skill und eine mit ihm im selben Projekt.</Nothing>
      )}
      {open.length ? <p className="text-xs text-muted-foreground">Nicht gemessen oder seit der Messung geändert: {open.map((skill) => skill.id).join(", ")}</p> : null}
    </Block>
  );
}
