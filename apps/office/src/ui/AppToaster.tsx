"use client";

import { Toaster, useIsMobile } from "@ugur/ui";

/** Messages of the app. On a phone they come from the top: at the bottom they lay over the field one types in. */
export function AppToaster() {
  const mobile = useIsMobile();
  return <Toaster position={mobile ? "top-center" : "bottom-right"} richColors closeButton />;
}
