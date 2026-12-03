import Link from "next/link";
import { Input, Textarea } from "@ugur/ui";
import { chatHref } from "@/src/lib/place";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Box, Labeled, Nothing, Notice, textLink } from "@/src/ui/parts";
import { answerGoal, startGoal } from "../actions";
import type { GoalDraft, GoalView } from "../types";
import { GoalReview } from "./GoalReview";

const day = (seconds: number) => new Date(seconds * 1000).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric" });
const OPEN = new Set(["running", "waiting_owner", "awaiting_acceptance"]);

/** Ugur's way in: a draft from the repository, with what he wants to stress. */
function StartGoal({ projectId, again }: { projectId: string; again: boolean }) {
  return (
    <ActionForm action={startGoal} values={{ projectId }} className="flex flex-col gap-2" aria-label="Ziel erarbeiten">
      <Labeled label="Worauf soll der Planer achten? (optional)" hint="Er liest das Repository auf einem deiner Rechner, sonst in der Cloud, und schreibt Bestandsaufnahme und Entwurf.">
        <Textarea name="note" rows={2} maxLength={4_000} placeholder="Zum Beispiel: Zielgruppe sind kleine Praxen; Version 1 bis Ende März." />
      </Labeled>
      <div>
        <Submit variant={again ? "outline" : undefined}>{again ? "Ziel überarbeiten" : "Ziel erarbeiten"}</Submit>
      </div>
    </ActionForm>
  );
}

/** A yes/no or choice question: the recommendation is checked, so sending the form takes it (Projektfabrik F1). */
function Choice({ id, question, options, recommended }: { id: string; question: string; options: string[]; recommended: string | null }) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="pb-1.5 text-sm">{question}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => (
          <label key={option} className="cursor-pointer">
            <input type="radio" name={`answer:${id}`} value={option} defaultChecked={option === recommended} className="peer sr-only" />
            <span className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-3 text-sm transition-colors peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
              {option}
              {option === recommended ? <span className="text-[0.6875rem] opacity-80">empfohlen</span> : null}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Questions the planner could not settle without Ugur; with the last answer it writes the draft again. */
function Questions({ draft }: { draft: GoalDraft }) {
  return (
    <ActionForm action={answerGoal} values={{ initiativeId: draft.initiativeId }} className="flex flex-col gap-3" aria-label="Rückfragen zum Ziel">
      {draft.openQuestions.map((question) =>
        question.options?.length ? (
          <Choice key={question.id} id={question.id} question={question.question} options={question.options} recommended={question.proposal} />
        ) : (
          <Labeled key={question.id} label={question.question} hint={question.proposal ? `Vorschlag: ${question.proposal}` : undefined}>
            <Input name={`answer:${question.id}`} maxLength={4_000} className="h-9" />
          </Labeled>
        ),
      )}
      <div>
        <Submit>Antworten senden</Submit>
      </div>
    </ActionForm>
  );
}

function DraftState({ draft, projectId }: { draft: GoalDraft; projectId: string }) {
  const talk = draft.threadId ? (
    <Link href={chatHref(draft.threadId, projectId)} className={textLink}>
      Zum Gespräch
    </Link>
  ) : null;
  if (draft.status === "running") return <p className="text-sm text-muted-foreground">Der Planer liest das Repository und schreibt den Entwurf. {talk}</p>;
  if (draft.status === "awaiting_acceptance") return <p className="text-sm">Der Entwurf ist fertig: Lies ihn, gib ihn frei oder schick ihn mit deinen Änderungen zurück. {talk}</p>;
  return (
    <Notice tone="error">
      Der Entwurf wartet auf dich{draft.note ? `: ${draft.note}` : "."} {talk}
    </Notice>
  );
}

/**
 * The goal of the project (ADR 0059, Z3): PRODUCT.md in the repository, against which every plan is made. Here Ugur
 * starts a draft, answers its questions, sends it back or approves it; the file reaches the repository as a pull request.
 */
export function ProjectGoal({ view, projectId, hasRepo, canManage }: { view: GoalView | null; projectId: string; hasRepo: boolean; canManage: boolean }) {
  if (!hasRepo) return <Nothing>Ein Ziel braucht ein Repository: Es steht dort als PRODUCT.md.</Nothing>;
  if (!view) return <Nothing>Der Stand des Ziels ist gerade nicht abrufbar.</Nothing>;
  const { goal, draft } = view;
  const open = draft && OPEN.has(draft.status) ? draft : null;
  return (
    <Box className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        {goal ? (
          <>
            Freigegeben am {goal.at ? day(goal.at) : "–"}, Fassung <span className="font-mono text-xs">{goal.sha.slice(0, 8)}</span>.{" "}
            {goal.prUrl ? (
              <a href={goal.prUrl} target="_blank" rel="noreferrer" className={textLink}>
                Pull Request
              </a>
            ) : null}{" "}
            Jede Planung liest die PRODUCT.md des Repositorys und plant gegen ihre Erfolgskriterien und Meilensteine.
          </>
        ) : (
          "Noch kein Ziel. Die PRODUCT.md im Repository hält Zweck, Nutzer, Erfolgskriterien, Nicht-Ziele, Leitplanken und Meilensteine fest; jede Planung richtet sich danach."
        )}
      </p>
      {open ? <DraftState draft={open} projectId={projectId} /> : null}
      {open?.openQuestions.length && canManage ? <Questions draft={open} /> : null}
      {open?.status === "awaiting_acceptance" ? <GoalReview draft={open} projectId={projectId} canManage={canManage} /> : null}
      {!open && canManage ? <StartGoal projectId={projectId} again={Boolean(goal)} /> : null}
    </Box>
  );
}
