import type { Metadata } from "next";

export const metadata: Metadata = { title: "Büro" };

/** The office itself is part of the frame (layout.tsx); this page only gives it its address. `?project=<id>` sets the scope. */
export default function Office() {
  return null;
}
