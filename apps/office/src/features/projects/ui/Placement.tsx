import { ActionForm, InstantSelect } from "@/src/ui/ActionForm";
import { Box, selectField } from "@/src/ui/parts";
import { setCoder, setPlacement } from "../actions";
import type { Project } from "../types";

const WHERE: Record<Project["placement"], { name: string; hint: string }> = {
  "local-first": {
    name: "Zuerst deine Rechner.",
    hint: "Ein Ticket geht an einen Rechner, der arbeitsbereit und frei ist, und läuft dort über dein Abo. Ist keiner frei, setzt der Entwickler in der Cloud um; der Schritt nennt den Grund.",
  },
  "local-only": {
    name: "Nur deine Rechner.",
    hint: "Ein Ticket wartet, bis ein Rechner frei ist, und sagt, worauf es wartet. Nichts davon läuft mit einem API-Modell.",
  },
  "cloud-only": {
    name: "Nur die Cloud.",
    hint: "Tickets und Gespräche dieses Projekts laufen nie auf deinen Rechnern.",
  },
};

const CODER: Record<NonNullable<Project["coder"]>, string> = { claude: "Claude Code", codex: "Codex", copilot: "GitHub Copilot" };

/** Where a project is implemented and with which coding CLI (ADR 0052, 0055); a choice is saved at once. */
export function Placement({ project, canManage }: { project: Project; canManage: boolean }) {
  const placement = project.placement ?? "local-first";
  const where = WHERE[placement];
  const coder = project.coder ?? "";
  return (
    <Box className="grid items-center gap-x-4 gap-y-3 @2xl:grid-cols-[1fr_16rem]">
      <p className="text-sm text-muted-foreground">
        <span className="font-medium text-foreground">{where.name}</span> {where.hint} Tickets setzt ein Rechner ab Autonomie „Ausgewogen“ um; ein Gespräch beantwortet er auf jeder Stufe.
      </p>
      <ActionForm action={setPlacement} values={{ projectId: project.id }}>
        <InstantSelect key={placement} name="placement" defaultValue={placement === "local-first" ? "" : placement} disabled={!canManage} aria-label="Ort der Umsetzung" className={selectField}>
          <option value="">Zuerst Rechner, sonst Cloud</option>
          <option value="local-only">Nur Rechner</option>
          <option value="cloud-only">Nur Cloud</option>
        </InstantSelect>
      </ActionForm>
      <p className="text-sm text-muted-foreground">
        <span className="font-medium text-foreground">{project.coder ? `${CODER[project.coder]}.` : "Coding-CLI nach Wahl der Plattform."}</span>{" "}
        {project.coder
          ? "Der Code dieses Projekts geht auf deinen Rechnern an kein anderes CLI; ist es dort nicht angemeldet, nimmt der Rechner das Projekt nicht."
          : project.modelPolicy === "strict"
            ? "Mit der strengen Datenrichtlinie ist das Claude Code."
            : "Das erste, das auf dem Rechner angemeldet ist und Kontingent hat: Claude Code, Codex, GitHub Copilot."}
      </p>
      <ActionForm action={setCoder} values={{ projectId: project.id }}>
        <InstantSelect key={coder} name="coder" defaultValue={coder} disabled={!canManage || placement === "cloud-only"} aria-label="Coding-CLI" className={selectField}>
          <option value="">Automatisch</option>
          <option value="claude">Claude Code</option>
          <option value="codex">Codex</option>
          <option value="copilot">GitHub Copilot</option>
        </InstantSelect>
      </ActionForm>
    </Box>
  );
}
