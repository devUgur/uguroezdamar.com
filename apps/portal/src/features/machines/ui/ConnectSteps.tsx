import { setupSteps } from "../setup";
import type { Stage } from "../types";
import { ReloadButton } from "./ReloadButton";
import { SetupSteps } from "./SetupSteps";

interface ConnectStepsProps {
  stage: Stage;
  /** The address of this portal, so the command opens the browser here. */
  portalOrigin: string;
}

/** How to connect a new machine: three steps, the commands to copy, and the approval in the browser. */
export function ConnectSteps({ stage, portalOrigin }: ConnectStepsProps) {
  return (
    <div className="flex flex-col gap-5">
      <SetupSteps steps={setupSteps(stage, portalOrigin)} />
      <div>
        <ReloadButton label="Reload the list" />
      </div>
    </div>
  );
}
