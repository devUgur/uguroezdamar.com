import { ViewTransition, type ReactNode } from "react";

/** Links that lead deeper (list → case study) carry this type; links that lead back carry `NAV_BACK`. */
export const NAV_FORWARD = ["nav-forward"];
export const NAV_BACK = ["nav-back"];
/** Links between sections of the same depth (header, footer): the content crossfades and the cut line runs under the header. */
export const NAV_LATERAL = ["nav-lateral"];

const direction = { "nav-forward": "nav-forward", "nav-back": "nav-back", "nav-lateral": "nav-lateral", default: "none" } as const;

/**
 * The content of a page slides a little in the direction of the navigation, while the header stays put.
 * Only navigations tagged by their link animate; the browser's back button and reloads swap instantly.
 * It belongs in each page, not in a layout: a layout persists, so it never enters or exits.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter={direction} exit={direction} default="none">
      {children}
    </ViewTransition>
  );
}
