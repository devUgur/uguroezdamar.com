"use client";

import { useCallback, useState } from "react";
import { createPortal } from "react-dom";
import { StageDialog, useIsMobile } from "@ugur/ui";
import { menuDrawer } from "../menuFrame";
import { WindowFrame, type WindowFrameProps } from "./WindowFrame";

type StageWindowProps = Omit<WindowFrameProps, "container"> & {
  /** The stage the window lies on; nothing is shown before it exists. */
  container: HTMLElement | null;
};

/**
 * A menu of the office as a window on the stage. On a phone there is no room for windows: there it is the drawer from
 * below, one at a time, as before.
 */
export function StageWindow({ container, control, ...frame }: StageWindowProps) {
  const phone = useIsMobile();
  const open = control.state !== "closed";
  const [present, setPresent] = useState(open);
  if (open && !present) setPresent(true);
  const gone = useCallback(() => setPresent(false), []);
  if (!container) return null;

  if (phone) {
    const { icon: Icon, title, subtitle, description, toolbar, children } = frame;
    return (
      <StageDialog
        open={control.state === "open"}
        onOpenChange={(next) => (next ? undefined : control.onClose())}
        container={container}
        title={
          <span className="flex min-w-0 items-center gap-2">
            <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{subtitle ? `${title} · ${subtitle}` : title}</span>
          </span>
        }
        description={description}
        toolbar={toolbar}
        drawerClassName={menuDrawer}
      >
        {children}
      </StageDialog>
    );
  }

  return present ? createPortal(<WindowFrame {...frame} container={container} control={control} onClosed={gone} />, container) : null;
}
