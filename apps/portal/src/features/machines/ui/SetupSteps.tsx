import type { SetupStep } from "../setup";
import { CopyBlock } from "./CopyBlock";

/** Numbered steps, each with a short text and the commands to copy. */
export function SetupSteps({ steps }: { steps: SetupStep[] }) {
  return (
    <ol className="flex flex-col gap-5">
      {steps.map((step, index) => (
        <li key={step.title} className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2">
          <span aria-hidden="true" className="flex h-6 w-6 items-center justify-center rounded-full border border-border font-mono text-xs">
            {index + 1}
          </span>
          <h3 className="text-sm font-medium leading-6">{step.title}</h3>
          <div className="col-start-2 flex min-w-0 flex-col gap-2">
            <p className="max-w-prose text-sm text-muted-foreground">{step.text}</p>
            {step.commands.map((command) => (
              <CopyBlock key={command} command={command} label={step.title} />
            ))}
          </div>
        </li>
      ))}
    </ol>
  );
}
