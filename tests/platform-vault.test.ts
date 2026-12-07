import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error: a plain .mjs of the action, without types.
import { commandData, envText, prepare, withFallback } from "../.github/actions/platform-vault/vault.mjs";

/** ADR 0072: what the deploy workflow does with the vault's answer. Values are hidden before anything names them. */
const answer = {
  project: "laden",
  stage: "development",
  variables: {
    CLOUDFLARE_API_TOKEN: "geheim-1",
    SITE_NAME: "Laden",
    PRIVATE_KEY: "-----BEGIN-----\r\nzeile-a\n\nzeile-b\n-----END-----",
    GITHUB_TOKEN: "fremd-1",
    NODE_OPTIONS: "--require ./x.js",
    "kleiner-name": "x",
    ZAHL: 3,
  },
  plain: ["SITE_NAME"],
};

describe("the vault's answer in a deploy run", () => {
  it("hides every line of a secret, and nothing of plain configuration", () => {
    const { masks, stage } = prepare(answer);
    expect(stage).toBe("development");
    expect(masks).toEqual(expect.arrayContaining(["geheim-1", "-----BEGIN-----", "zeile-a", "zeile-b", "-----END-----"]));
    expect(masks).not.toContain("Laden");
    expect(masks).not.toContain("");
    // A value under a name the run keeps is still a value that was read.
    expect(masks).toContain("fremd-1");
  });

  it("never replaces a name that belongs to the run, and takes no malformed one", () => {
    const { entries, skipped } = prepare(answer);
    expect(entries.map((entry: { name: string }) => entry.name)).toEqual(["CLOUDFLARE_API_TOKEN", "PRIVATE_KEY", "SITE_NAME"]);
    expect(skipped).toEqual(["GITHUB_TOKEN", "NODE_OPTIONS"]);
    expect(() => prepare({ error: "nein" })).toThrow("keine Variablen");
    expect(() => prepare(null)).toThrow("keine Variablen");
  });

  it("writes each value as one value, whatever it contains", () => {
    const hex = ["aa", "bb", "cc"];
    const text = envText(
      [
        { name: "A", value: "eins\nB=zwei" },
        { name: "C", value: "enthält vault_bb selbst" },
      ],
      () => hex.shift() ?? "zz",
    );
    // The second value contains the delimiter drawn first, so another one is drawn.
    expect(text).toBe("A<<vault_aa\neins\nB=zwei\nvault_aa\nC<<vault_cc\nenthält vault_bb selbst\nvault_cc\n");
    expect(envText([], () => "aa")).toBe("");
  });

  it("escapes what a workflow command would read as its own syntax", () => {
    expect(commandData("50%\r\nx")).toBe("50%25%0D%0Ax");
  });

  it("takes the repository's secrets only for what the vault did not give", () => {
    const fromVault = [{ name: "CLOUDFLARE_API_TOKEN", value: "aus-dem-tresor" }];
    expect(withFallback(fromVault, { CLOUDFLARE_API_TOKEN: "aus-github", CLOUDFLARE_ACCOUNT_ID: "konto" })).toEqual([
      { name: "CLOUDFLARE_API_TOKEN", value: "aus-dem-tresor" },
      { name: "CLOUDFLARE_ACCOUNT_ID", value: "konto" },
    ]);
    expect(withFallback([], { CLOUDFLARE_API_TOKEN: "", CLOUDFLARE_ACCOUNT_ID: "" })).toEqual([]);
  });
});

describe("the deploy workflow and the vault", () => {
  const workflow = readFileSync(resolve(__dirname, "..", ".github/workflows/project-deploy.yml"), "utf8").replaceAll("\r\n", "\n");
  const main = readFileSync(resolve(__dirname, "..", ".github/actions/platform-vault/main.mjs"), "utf8");

  it("lets exactly the deploying jobs show their identity", () => {
    const jobs = workflow.split(/\n {2}(?=[a-z]+:\n {4}(?:needs|runs-on))/).slice(1);
    const withIdentity = jobs.filter((job) => /id-token: write/.test(job)).map((job) => job.slice(0, job.indexOf(":")));
    expect(withIdentity).toEqual(["deploy", "preview", "teardown"]);
    // Every such job reads the vault first, and the credentials check reads what that step set.
    for (const job of jobs.filter((entry) => /id-token: write/.test(entry))) {
      expect(job.indexOf("platform-vault@")).toBeGreaterThan(0);
      expect(job.indexOf("platform-vault@")).toBeLessThan(job.indexOf("platform-cloudflare@"));
      expect(job).toContain("api-token: ${{ env.CLOUDFLARE_API_TOKEN }}");
    }
  });

  it("masks before it names or writes, and prints no value", () => {
    expect(main.indexOf("::add-mask::${commandData(mask)}")).toBeLessThan(main.indexOf("appendFileSync(env.GITHUB_ENV"));
    expect(main).not.toMatch(/console\.log\([^)]*\.value/);
  });
});
