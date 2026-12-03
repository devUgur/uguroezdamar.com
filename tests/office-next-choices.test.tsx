import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NextChoices } from "../apps/office/src/features/agents/ui/chat/NextChoices";

/** Flow plan K4: the choice under the newest answer, A to E, the recommended one marked, keys 1 to n named. */
describe("the choice buttons", () => {
  it("letters the options, marks the recommendation and names the keys", () => {
    const html = renderToStaticMarkup(
      <NextChoices options={[{ label: "Sprint 2 starten", recommended: true }, { label: "Erst die Rückfragen" }, { label: "Neues Vorhaben" }]} onPick={() => undefined} />,
    );
    expect(html).toContain("Taste 1–3");
    expect(html.match(/<button/g)).toHaveLength(3);
    expect(html.indexOf(">A<")).toBeLessThan(html.indexOf("Sprint 2 starten"));
    expect(html).toContain(">C<");
    expect(html.match(/empfohlen/g)).toHaveLength(1);
  });
});
