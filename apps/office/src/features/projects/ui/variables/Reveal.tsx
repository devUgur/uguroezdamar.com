"use client";

import { useEffect, useState, useTransition } from "react";
import { EyeIcon, EyeOffIcon } from "lucide-react";
import { Button, Spinner, toast } from "@ugur/ui";
import { CopyBlock } from "@/src/ui/CopyBlock";
import { revealVariable } from "../../variable-actions";
import type { VariableOwner } from "../../variable-types";

interface RevealProps {
  owner: VariableOwner;
  name: string;
  stage: string;
  /** A kept version instead of the current value. */
  version?: number;
}

/** How long a revealed value stays on screen before it hides itself again. */
const SHOWN_MS = 30_000;

/** Shows one value on request. Every reveal is logged by the API; the value lives in this component only, for half a minute. */
export function Reveal({ owner, name, stage, version }: RevealProps) {
  const [value, setValue] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (value === null) return;
    const timer = setTimeout(() => setValue(null), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [value]);

  if (value !== null) {
    return (
      <div className="flex min-w-0 flex-1 basis-full items-center gap-2">
        <div className="min-w-0 flex-1">
          <CopyBlock command={value} label={name} />
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={() => setValue(null)}>
          <EyeOffIcon />
          Verbergen
        </Button>
      </div>
    );
  }
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const answer = await revealVariable(owner, name, stage, version);
          if (answer.ok && answer.value !== undefined) setValue(answer.value);
          else toast.error(answer.message);
        })
      }
    >
      {pending ? <Spinner /> : <EyeIcon />}
      Aufdecken
    </Button>
  );
}
