import { ActionForm, InstantSelect } from "@/src/ui/ActionForm";
import { Box, selectField } from "@/src/ui/parts";
import { setModelPolicy } from "../actions";
import type { Project } from "../types";

const HINT: Record<Project["modelPolicy"], string> = {
  strict: "Nur Anbieter, deren Bedingungen eine Auswertung ausschließen: Claude, OpenAI, Workers AI, Modal und eigene, die du so markiert hast.",
  open: "Alle Anbieter mit Schlüssel, auch solche, die Eingaben zum Training nutzen dürfen. Nur für Repositories ohne Kundendaten und Geheimnisse.",
};

/** The project's data policy (ADR 0033); a choice is saved at once. */
export function ModelPolicy({ project, canManage }: { project: Project; canManage: boolean }) {
  const value = project.modelPolicyExplicit ? project.modelPolicy : "";
  return (
    <Box className="grid items-center gap-x-4 gap-y-3 @2xl:grid-cols-[1fr_16rem]">
      <p className="text-sm text-muted-foreground">
        <span className="font-medium text-foreground">{project.modelPolicy === "strict" ? "Streng." : "Offen."}</span> {HINT[project.modelPolicy]}
      </p>
      <ActionForm action={setModelPolicy} values={{ projectId: project.id }}>
        <InstantSelect key={value} name="modelPolicy" defaultValue={value} disabled={!canManage} aria-label="Datenrichtlinie" className={selectField}>
          <option value="">Wie das Repository ({project.visibility === "private" ? "streng" : "offen"})</option>
          <option value="strict">Streng</option>
          <option value="open">Offen</option>
        </InstantSelect>
      </ActionForm>
    </Box>
  );
}
