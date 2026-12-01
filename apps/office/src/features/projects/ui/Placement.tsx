import { CODER_LABELS, type CoderId, LOCAL_CODERS, OPEN_CODERS } from "@/src/lib/seat";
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

const SUBSCRIPTIONS: readonly CoderId[] = ["claude", "codex", "copilot"];

/** What a project's choice of plan means for its code (apps/api nodes/port.ts, pickCoder). */
function chosenHint(coder: CoderId, strict: boolean): string {
  if (LOCAL_CODERS.includes(coder)) return "Das Modell läuft auf deinem Rechner, der Code verlässt ihn nicht. Hat der Rechner dort kein Modell gewählt oder läuft der Modellserver nicht, nimmt er das Projekt nicht.";
  if (OPEN_CODERS.includes(coder) && strict) return "Die strenge Datenrichtlinie dieses Projekts lässt diesen Anbieter nicht zu: Kein Rechner nimmt das Projekt, bis du die Wahl oder die Richtlinie änderst.";
  return "Der Code dieses Projekts geht auf deinen Rechnern an keinen anderen Anbieter; ist er dort nicht angemeldet, nimmt der Rechner das Projekt nicht.";
}

/** Where a project is implemented and with which plan (ADR 0052, 0055); a choice is saved at once. */
export function Placement({ project, canManage }: { project: Project; canManage: boolean }) {
  const placement = project.placement ?? "local-first";
  const where = WHERE[placement];
  const coder = project.coder ?? "";
  const strict = project.modelPolicy === "strict";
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
        <span className="font-medium text-foreground">{project.coder ? `${CODER_LABELS[project.coder]}.` : "Coding-CLI nach Wahl der Plattform."}</span>{" "}
        {project.coder
          ? chosenHint(project.coder, strict)
          : strict
            ? "Mit der strengen Datenrichtlinie ist das Claude Code. Ein lokales Modell kannst du hier wählen: Es ist der strengste Ort."
            : "Das erste Abo, das auf dem Rechner angemeldet ist und Kontingent hat: Claude Code, Codex, GitHub Copilot, Z.ai GLM. Ein lokales Modell nur, wenn du es hier wählst."}
      </p>
      <ActionForm action={setCoder} values={{ projectId: project.id }}>
        <InstantSelect key={coder} name="coder" defaultValue={coder} disabled={!canManage || placement === "cloud-only"} aria-label="Coding-CLI" className={selectField}>
          <option value="">Automatisch</option>
          <optgroup label="Deine Abos">
            {SUBSCRIPTIONS.map((id) => <option key={id} value={id}>{CODER_LABELS[id]}</option>)}
          </optgroup>
          <optgroup label="Andere Anbieter (über Claude Code)">
            {OPEN_CODERS.map((id) => <option key={id} value={id} disabled={strict && project.coder !== id}>{CODER_LABELS[id]}{strict ? " – nicht bei strenger Datenrichtlinie" : ""}</option>)}
          </optgroup>
          <optgroup label="Auf dem Rechner (über Claude Code)">
            {LOCAL_CODERS.map((id) => <option key={id} value={id}>{CODER_LABELS[id]}</option>)}
          </optgroup>
        </InstantSelect>
      </ActionForm>
    </Box>
  );
}
