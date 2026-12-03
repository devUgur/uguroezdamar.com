"use client";

import { useCallback, useMemo, useState, useTransition } from "react";
import { ArrowRightIcon } from "lucide-react";
import { Button, toast } from "@ugur/ui";
import { answerInitiative, type ActionResult } from "../../actions";
import type { OfficeInitiative } from "../../types";
import { CommandBar, type CommandBarProps } from "../command/CommandBar";
import { AgentAvatar } from "../hud/AgentAvatar";
import { ProjectName } from "../projects/marks";
import { AnswerChoices } from "./AnswerChoices";
import { openQuestions } from "./work";

interface CommandDockProps extends Omit<CommandBarProps, "answering"> {
  initiatives: OfficeInitiative[];
  /** Opens the initiative a question belongs to, with all of its questions and its plan. */
  onInitiative: (id: string) => void;
}

/**
 * The office's input, and above it what the team asks Ugur: one question at a time, like a line of chat. While one is
 * shown, what he types is the answer to it; once the last question of a planning is answered, the team goes on.
 */
export function CommandDock({ initiatives, onInitiative, ...bar }: CommandDockProps) {
  const { agents, scope, onSent } = bar;
  // Answered here, before the board says so; set aside for now.
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const [later, setLater] = useState<ReadonlySet<string>>(new Set());
  const [pending, startTransition] = useTransition();
  const questions = useMemo(() => openQuestions(initiatives, scope, answered), [initiatives, scope, answered]);
  const current = questions.find((question) => !later.has(question.id)) ?? null;
  const asker = current ? (agents.find((agent) => agent.id === current.askedBy) ?? null) : null;
  const name = asker?.name ?? "das Team";

  const answer = useCallback(
    async (text: string): Promise<ActionResult> => {
      if (!current) return { ok: false, error: "Die Frage ist schon beantwortet." };
      const result = await answerInitiative(current.initiativeId, [{ id: current.id, answer: text }]);
      if (!result.ok) return result;
      setAnswered((before) => new Set(before).add(current.id));
      onSent?.();
      return result;
    },
    [current, onSent],
  );
  const answering = useMemo(() => (current ? { to: name, onAnswer: answer } : null), [current, name, answer]);

  return (
    <>
      {current ? (
        <section aria-label="Rückfrage an dich" className="pointer-events-auto flex items-start gap-2.5 rounded-2xl border border-primary bg-background/95 p-2.5 shadow-lg backdrop-blur-sm">
          {asker ? <AgentAvatar agent={asker} activity="waiting" size="sm" className="mt-0.5" /> : null}
          <div className="grid min-w-0 flex-1 gap-1 text-xs leading-snug">
            <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span className="font-semibold">{name}</span>
              <ArrowRightIcon className="size-3 shrink-0 opacity-70" aria-label="an" />
              <span className="font-semibold text-primary">dich</span>
              <ProjectName id={current.projectId} className="text-[0.6875rem] text-muted-foreground" />
              <span className="ml-auto shrink-0 text-muted-foreground">
                {questions.indexOf(current) + 1} von {questions.length}
              </span>
            </p>
            <p className="text-sm">{current.question}</p>
            {current.why ? <p className="text-muted-foreground">Warum: {current.why}</p> : null}
            {current.proposal && !current.options.length ? <p className="text-muted-foreground">Vorschlag: {current.proposal}</p> : null}
            {current.options.length ? (
              <AnswerChoices
                options={current.options}
                recommended={current.proposal}
                disabled={pending}
                onPick={(option) =>
                  startTransition(async () => {
                    const result = await answer(option);
                    if (!result.ok) toast.error(result.error ?? "Antwort konnte nicht gesendet werden.");
                  })
                }
              />
            ) : null}
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {current.proposal && !current.options.length ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={pending}
                  onClick={() =>
                    startTransition(async () => {
                      const result = await answer(current.proposal ?? "");
                      if (!result.ok) toast.error(result.error ?? "Antwort konnte nicht gesendet werden.");
                    })
                  }
                >
                  Vorschlag übernehmen
                </Button>
              ) : null}
              <Button type="button" size="sm" variant="ghost" onClick={() => setLater((before) => new Set(before).add(current.id))}>
                Später
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => onInitiative(current.initiativeId)}>
                Alle ansehen
              </Button>
            </div>
          </div>
        </section>
      ) : null}
      <CommandBar {...bar} answering={answering} />
    </>
  );
}
