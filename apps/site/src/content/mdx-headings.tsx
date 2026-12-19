import { Children, isValidElement, type ReactNode } from "react";

import { headingId } from "@/src/content/headings";

/** The plain text of rendered MDX children, for heading anchors. */
function textOf(node: ReactNode): string {
  return Children.toArray(node)
    .map((child) => {
      if (typeof child === "string" || typeof child === "number") return String(child);
      return isValidElement<{ children?: ReactNode }>(child) ? textOf(child.props.children) : "";
    })
    .join("");
}

/** A chapter heading with an anchor, so a case study can list and link its chapters (see `chapters()`). */
export function MdxHeading2({ children }: { children?: ReactNode }) {
  return <h2 id={headingId(textOf(children))}>{children}</h2>;
}
