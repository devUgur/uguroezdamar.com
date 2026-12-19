/** The anchor of a heading: lower case, letters and digits joined by dashes ("Status & Retrospective" → "status-retrospective"). */
export function headingId(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** The chapters of an MDX body: every second-level heading, with the same anchor the rendered heading gets. */
export function chapters(body: string): Array<{ id: string; title: string }> {
  return Array.from(body.matchAll(/^## +(.+?)\s*$/gm), (match) => {
    const title = (match[1] ?? "").replace(/[*_`]/g, "");
    return { id: headingId(title), title };
  });
}
