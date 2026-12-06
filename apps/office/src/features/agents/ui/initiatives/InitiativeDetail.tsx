"use client";

import { useEffect, useState, useTransition } from "react";
import { cn } from "@ugur/core";
import { Button, toast } from "@ugur/ui";
import { answerInitiative, approveInitiative, approveReview, loadInitiativePlan, openInitiativeChat, reviseInitiative, skipReview } from "../../actions";
import type { AgentSummary, OfficeInitiative, OfficePlan } from "../../types";
import { DeliveryProgress } from "../board/DeliveryProgress";
import { openThread } from "../chat/ThreadLink";
import { InitiativePlan } from "./InitiativePlan";
import { DesignDecision } from "./DesignDecision";
import { DesignPreview } from "./DesignPreview";
import { PLANNING_STEPS, REVIEW_STEPS, waitsForDesign } from "./phase";
import { planKey } from "./plan";
import { PlanDecision } from "./PlanDecision";
import { ReviewDecision } from "./ReviewDecision";
import { AnswerChoices } from "../work/AnswerChoices";

interface InitiativeDetailProps {
  initiative: OfficeInitiative;
  agents: AgentSummary[];
  onChanged: () => void;
}

const fieldClass = "rounded-md border border-border bg-background p-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** One initiative: the wish, Ugur's open questions, the plan with its sprints, his decision about it and the team's artifacts. */
export function InitiativeDetail({ initiative, agents, onChanged }: InitiativeDetailProps) {
  const [pending, startTransition] = useTransition();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [artifact, setArtifact] = useState(initiative.artifacts.at(-1)?.kind ?? null);
  const open = initiative.questions.filter((question) => !question.answer);
  // Questions the asking agent recommended an answer for: one click takes them all, an answer already given stays.
  const recommended = open.filter((question) => question.proposal);
  const shown = initiative.artifacts.find((entry) => entry.kind === artifact) ?? null;
  const review = initiative.review ?? null;
  const reviewOpen = review?.status === "awaiting_acceptance" || review?.status === "waiting_owner";
  // Before the plan the design waits for its own approval (O4).
  const design = initiative.design ?? null;
  const atDesign = waitsForDesign(initiative);
  const [plan, setPlan] = useState<OfficePlan | null>(null);
  // The plan is read when the detail opens and again whenever the planning moved on.
  const key = planKey(initiative);
  useEffect(() => {
    let cancelled = false;
    void loadInitiativePlan(initiative.id).then((loaded) => !cancelled && setPlan(loaded));
    return () => {
      cancelled = true;
    };
  }, [initiative.id, key]);

  function act(work: () => Promise<{ ok: boolean; error?: string }>, success: string) {
    startTransition(async () => {
      const result = await work();
      if (!result.ok) toast.error(result.error ?? "Aktion fehlgeschlagen.");
      else {
        toast.success(success);
        onChanged();
      }
    });
  }

  /** The conversation about this plan: questions, variants, and change requests the planner sends back into the planning. */
  function talk() {
    startTransition(async () => {
      const result = await openInitiativeChat(initiative.id);
      if (result.ok && result.threadId) openThread(result.threadId);
      else toast.error(result.error ?? "Das Gespräch konnte nicht geöffnet werden.");
    });
  }

  return (
    <>
        <section className="flex flex-col gap-1">
            <p className="whitespace-pre-line text-sm">{initiative.brief}</p>
          {Object.keys(initiative.backlog).length ? (
            <p className="text-xs text-muted-foreground">
              Backlog: {initiative.backlog.epic ?? 0} Epics, {initiative.backlog.story ?? 0} Stories, {initiative.backlog.task ?? 0} Tasks
            </p>
          ) : null}
          <Button type="button" variant="outline" size="sm" className="mt-1 self-start" disabled={pending} onClick={talk}>
            Mit dem Planer sprechen
          </Button>
        </section>

        {open.length ? (
          <form
            className="flex flex-col gap-3 rounded-lg border border-destructive/40 p-3"
            onSubmit={(event) => {
              event.preventDefault();
              act(() => answerInitiative(initiative.id, open.map((question) => ({ id: question.id, answer: answers[question.id] ?? "" })).filter((entry) => entry.answer.trim())), "Antworten gesendet, das Team plant weiter.");
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-sans text-sm font-medium">Rückfragen an dich</h3>
              {recommended.length ? (
                <button
                  type="button"
                  className="text-xs underline underline-offset-2"
                  onClick={() => setAnswers((current) => ({ ...Object.fromEntries(recommended.map((question) => [question.id, question.proposal ?? ""])), ...current }))}
                >
                  Alle Empfehlungen übernehmen
                </button>
              ) : null}
            </div>
            {open.map((question) => {
              const options = question.options ?? [];
              const field = `answer-${question.id}`;
              return (
                <div key={question.id} className="flex flex-col gap-1 text-sm">
                  <label htmlFor={field}>{question.question}</label>
                  {question.why ? <span className="text-xs text-muted-foreground">Warum: {question.why}</span> : null}
                  {options.length ? (
                    <AnswerChoices
                      options={options}
                      recommended={question.proposal}
                      selected={answers[question.id] ?? null}
                      onPick={(option) => setAnswers((current) => ({ ...current, [question.id]: option }))}
                    />
                  ) : null}
                  <textarea
                    id={field}
                    rows={options.length ? 1 : 2}
                    className={fieldClass}
                    placeholder={options.length ? "Oder eigene Antwort" : question.proposal ? `Vorschlag: ${question.proposal}` : ""}
                    value={answers[question.id] ?? ""}
                    onChange={(event) => setAnswers((current) => ({ ...current, [question.id]: event.target.value }))}
                  />
                  {question.proposal && !options.length ? (
                    <button type="button" className="self-start text-xs underline underline-offset-2" onClick={() => setAnswers((current) => ({ ...current, [question.id]: question.proposal ?? "" }))}>
                      Vorschlag übernehmen
                    </button>
                  ) : null}
                </div>
              );
            })}
            <Button type="submit" disabled={pending || open.some((question) => !(answers[question.id] ?? "").trim())}>
              Antworten senden
            </Button>
          </form>
        ) : null}

        {plan ? <InitiativePlan plan={plan} approved={initiative.planning?.status === "done"} /> : null}

        {atDesign && design ? (
          <>
            <DesignPreview design={design} />
            <DesignDecision
              design={design}
              pending={pending}
              onApprove={() => act(() => approveInitiative(initiative.id), "Entwurf freigegeben, der Pull Request ist offen und der Planer plant.")}
              onRevise={(changes) => act(() => reviseInitiative(initiative.id, changes), "Änderungen gesendet, der Designer zeichnet neu.")}
            />
          </>
        ) : initiative.planning?.status === "awaiting_acceptance" ? (
          <PlanDecision
            plan={plan}
            pending={pending}
            onApprove={() => act(() => approveInitiative(initiative.id), "Planung freigegeben, der erste Sprint startet.")}
            onRevise={(changes) => act(() => reviseInitiative(initiative.id, changes), "Änderungen gesendet, der Planer überarbeitet den Plan.")}
          />
        ) : null}

        {review && reviewOpen ? (
          <ReviewDecision
            review={review}
            patch={initiative.patch ?? null}
            pending={pending}
            onApprove={() => act(() => approveReview(initiative.id), "Änderungen übernommen, der nächste Sprint startet.")}
            onRevise={(changes) => act(() => reviseInitiative(initiative.id, changes), "Änderungen gesendet, der Planer überarbeitet den Rückblick.")}
            onSkip={() => act(() => skipReview(initiative.id), "Der nächste Sprint startet wie geplant.")}
          />
        ) : null}

        {review && review.status === "running" ? <DeliveryProgress delivery={review} agents={agents} onChanged={onChanged} steps={REVIEW_STEPS} title="Rückblick" /> : null}

        {initiative.planning ? <DeliveryProgress delivery={initiative.planning} agents={agents} onChanged={onChanged} steps={PLANNING_STEPS} title="Planung" /> : null}

      <section aria-label="Ergebnisse" className="flex flex-col gap-2">
        <nav aria-label="Artefakte" className="flex flex-wrap gap-1">
          {initiative.artifacts.map((entry) => (
            <button
              key={entry.kind}
              type="button"
              aria-pressed={entry.kind === artifact}
              onClick={() => setArtifact(entry.kind)}
              className={cn("rounded-md border border-border px-2 py-1 text-xs hover:bg-accent", entry.kind === artifact && "bg-accent font-medium")}
            >
              {[...PLANNING_STEPS, ...REVIEW_STEPS].find((step) => step.step === entry.kind)?.label ?? entry.kind}
              {entry.version > 1 ? ` · v${entry.version}` : ""}
            </button>
          ))}
        </nav>
        {shown?.kind === "design" && design ? (
          atDesign ? <p className="text-sm text-muted-foreground">Der Entwurf steht oben zur Freigabe.</p> : <DesignPreview design={design} />
        ) : shown ? (
          <article className="whitespace-pre-line break-words rounded-lg border border-border bg-card p-4 text-sm leading-relaxed">{shown.content}</article>
        ) : (
          <p className="text-sm text-muted-foreground">Noch keine Ergebnisse. Das erste Artefakt erscheint, sobald der Eingang fertig ist.</p>
        )}
      </section>
    </>
  );
}
