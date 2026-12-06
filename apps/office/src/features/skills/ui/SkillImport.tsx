"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import { Button, Input, Spinner, toast } from "@ugur/ui";
import { Box, Labeled } from "@/src/ui/parts";
import { previewSkill } from "../actions";
import type { Named } from "../types";
import { SkillPreviewCard } from "./SkillPreviewCard";

interface SkillImportProps {
  team: Named[];
  projects: Named[];
  agentId: string | null;
  /** The project preselected under "In"; the inspector passes the project in view. */
  projectId?: string | null;
  onInstalled?: () => void;
}

/**
 * Paste, check, install (ADR 0068, O7b): the pasted address goes to the API, which reads and checks the skill; the
 * preview shows what would go in, and only the button under it installs. A repository with several skills answers
 * with a choice first.
 */
export function SkillImport({
  team,
  projects,
  agentId,
  projectId = null,
  onInstalled,
}: SkillImportProps) {
  const [state, submit, pending] = useActionState(previewSkill, null);
  const [input, setInput] = useState("");
  const [hidden, setHidden] = useState<typeof state>(null);
  useEffect(() => {
    if (state && !state.ok) toast.error(state.message);
  }, [state]);
  const preview = state?.ok && state !== hidden ? state.preview : null;

  return (
    <div className="flex flex-col gap-3">
      <Box>
        <form
          aria-busy={pending}
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(
              event.currentTarget,
              (event.nativeEvent as SubmitEvent).submitter,
            );
            startTransition(() => submit(data));
          }}
        >
          <Labeled
            label="Adresse oder Befehl"
            hint="Eine Seite von skills.sh, eine GitHub-Adresse oder ein kopierter Befehl wie npx skills add owner/repo --skill name. Nur öffentliche Repositories."
          >
            <Input
              name="input"
              required
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="https://skills.sh/owner/repo/skill"
              autoComplete="off"
              spellCheck={false}
              className="h-9 font-mono text-sm"
            />
          </Labeled>
          <div>
            <Button type="submit" size="sm" disabled={pending || !input.trim()}>
              {pending ? <Spinner /> : null}
              Prüfen
            </Button>
          </div>

          {preview?.kind === "choose" ? (
            <fieldset className="flex flex-col gap-2 border-t border-border/60 pt-3">
              <legend className="mb-2 text-sm">
                In {preview.source.owner}/{preview.source.repo} liegen{" "}
                {preview.choices.length} Skills. Welchen?
              </legend>
              <div className="flex flex-wrap gap-2">
                {preview.choices.map((choice) => (
                  <Button
                    key={choice.path}
                    type="submit"
                    name="path"
                    value={choice.path}
                    variant="outline"
                    size="sm"
                    disabled={pending}
                    title={choice.path}
                  >
                    {choice.name}
                  </Button>
                ))}
              </div>
            </fieldset>
          ) : null}
        </form>
      </Box>

      {preview?.kind === "skill" ? (
        <SkillPreviewCard
          preview={preview}
          input={state?.input ?? input}
          team={team}
          projects={projects}
          agentId={agentId}
          projectId={projectId}
          onInstalled={() => {
            setHidden(state);
            setInput("");
            onInstalled?.();
          }}
        />
      ) : null}
    </div>
  );
}
