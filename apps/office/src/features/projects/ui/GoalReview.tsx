import { Textarea } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Labeled, Notice } from "@/src/ui/parts";
import { approveGoal, reviseGoal } from "../actions";
import type { GoalDraft } from "../types";

const textBox = "max-h-96 overflow-auto rounded-md border border-border/60 bg-background p-3 font-mono text-xs whitespace-pre-wrap";

/** A finished draft of PRODUCT.md: what the planner found, the file itself, and Ugur's decision about it. */
export function GoalReview({ draft, projectId, canManage }: { draft: GoalDraft; projectId: string; canManage: boolean }) {
  return (
    <div className="flex flex-col gap-3">
      {draft.assessment ? (
        <details className="rounded-md border border-border/60">
          <summary className="cursor-pointer px-3 py-2 text-sm font-medium">Bestandsaufnahme</summary>
          <div className={`${textBox} rounded-none border-0 border-t`}>{draft.assessment}</div>
        </details>
      ) : null}
      {draft.product ? (
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium">Entwurf der PRODUCT.md{draft.version ? ` (Fassung ${draft.version})` : ""}</p>
          <div className={textBox}>{draft.product}</div>
        </div>
      ) : (
        <Notice tone="error">Der Entwurf ist so nicht verwendbar: {draft.problems.join(" ")} Schick ihn mit einem Hinweis zurück.</Notice>
      )}
      {canManage ? (
        <>
          {draft.product ? (
            <ActionForm action={approveGoal} values={{ projectId }}>
              <Submit confirm="PRODUCT.md per Pull Request anlegen">Ziel freigeben</Submit>
            </ActionForm>
          ) : null}
          <ActionForm action={reviseGoal} values={{ projectId }} clear className="flex flex-col gap-2" aria-label="Änderungen am Ziel">
            <Labeled label="Änderungen oder Antworten auf die offenen Fragen" hint="Der Planer schreibt die Datei damit neu; alles andere bleibt.">
              <Textarea name="changes" rows={4} minLength={10} maxLength={4_000} placeholder="Zum Beispiel: Nutzer sind kleine Praxen. Meilenstein 2 streichen. Frage 1: Google-Kalender zuerst." />
            </Labeled>
            <div>
              <Submit variant="outline">Änderungen verlangen</Submit>
            </div>
          </ActionForm>
        </>
      ) : null}
    </div>
  );
}
