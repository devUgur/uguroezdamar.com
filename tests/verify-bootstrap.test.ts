import { describe, expect, it } from "vitest";
import { checkTemplate, HTML_CHECK, MARKDOWN_CHECK, MARKDOWN_CONFIG } from "../apps/api/src/workflow/verify-bootstrap.ts";

/**
 * Planungs-Pipeline PL3: the platform writes the check script from a template the moment a check misses it. On dev
 * (07.12.2026) models wrote it for up to 13 rounds and never got it green.
 */
const scripts = (template: ReturnType<typeof checkTemplate>) => (JSON.parse(template!.files[0]!.content) as { scripts: Record<string, string> }).scripts;

describe("the check a repository gets", () => {
  it("leaves a repository with a check alone and builds one from the repository's own scripts", () => {
    expect(checkTemplate({ packageJson: JSON.stringify({ scripts: { check: "vitest run" } }), files: ["package.json"] })).toBeNull();
    const own = checkTemplate({
      packageJson: JSON.stringify({ name: "app", scripts: { dev: "next dev", lint: "eslint .", typecheck: "tsc --noEmit", test: "vitest run" } }, null, 4),
      files: ["package.json", "src/index.ts"],
    });
    expect(scripts(own)).toMatchObject({ dev: "next dev", check: "npm run lint && npm run typecheck && npm run test" });
    expect(own!.files[0]!.content).toContain('\n    "name": "app"');
    expect(own!.summary).toContain("lint, typecheck, test");
  });

  it("takes npm's placeholder test for no test, and does not guess for code it cannot run", () => {
    const placeholder = JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } });
    expect(checkTemplate({ packageJson: placeholder, files: ["package.json", "index.js"] })).toBeNull();
    expect(checkTemplate({ packageJson: null, files: ["go.mod", "cmd/repoan/main.go", "README.md"] })).toBeNull();
    expect(checkTemplate({ packageJson: "{ kaputt", files: ["package.json", "index.html"] })).toBeNull();
  });

  it("checks HTML with HTMLHint and Markdown with markdownlint, with rules for faults, not style", () => {
    const site = checkTemplate({ packageJson: null, files: ["index.html", "about/index.html", "README.md", "node_modules/x/a.js"], name: "mein-neues-projekt" });
    expect(scripts(site).check).toBe(HTML_CHECK);
    expect(JSON.parse(site!.files[0]!.content)).toMatchObject({ name: "mein-neues-projekt", private: true });

    const docs = checkTemplate({ packageJson: null, files: ["README.md", "docs/guide.md"] });
    expect(scripts(docs).check).toBe(MARKDOWN_CHECK);
    expect(docs!.files.map((file) => file.path)).toEqual(["package.json", MARKDOWN_CONFIG]);
    expect(docs!.files[1]!.content).toContain('"MD013": false');
    // An own configuration stays.
    expect(checkTemplate({ packageJson: null, files: ["README.md", ".markdownlint.json"] })!.files).toHaveLength(1);
  });
});
