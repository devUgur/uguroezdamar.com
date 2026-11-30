import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  MIN_INFISICAL_VERSION,
  compareIdentities,
  firstEmail,
  githubOwner,
  pairedNodeIds,
  parseInfisicalProfile,
  parseNeonEmail,
  versionAtLeast,
} from "../tooling/cli/src/lib/machine-setup.ts";

describe("machine setup helpers", () => {
  it("compares the Infisical CLI version with the minimum for named profiles", () => {
    expect(versionAtLeast("infisical version 0.43.116", MIN_INFISICAL_VERSION)).toBe(false);
    expect(versionAtLeast("infisical version 0.43.145", MIN_INFISICAL_VERSION)).toBe(true);
    expect(versionAtLeast("infisical version 0.45.15", MIN_INFISICAL_VERSION)).toBe(true);
    expect(versionAtLeast("infisical version 1.0.0", MIN_INFISICAL_VERSION)).toBe(true);
    expect(versionAtLeast("no version here", MIN_INFISICAL_VERSION)).toBe(false);
  });

  it("reads account, profile and organization from `infisical profile current`", () => {
    const text = [
      "Profile: uguroezdamar",
      "Selected via: directory scope (C:\\Projects\\uguroezdamar.com)",
      "Email: Person@Example.com",
      "Organization: uguroezdamar (412c0a1a-b05d-4ceb-adac-0be796c08f69)",
    ].join("\n");
    expect(parseInfisicalProfile(text)).toEqual({ profile: "uguroezdamar", email: "person@example.com", organization: "uguroezdamar" });
    expect(parseInfisicalProfile("")).toEqual({ profile: null, email: null, organization: null });
  });

  it("finds a mail address in CLI output and in Neon's JSON", () => {
    expect(firstEmail("associated with the email Person@Example.com.")).toBe("person@example.com");
    expect(firstEmail("not signed in")).toBeNull();
    expect(parseNeonEmail(JSON.stringify({ login: "a", email: "Person@Example.com" }))).toBe("person@example.com");
    expect(parseNeonEmail(JSON.stringify({ login: "no-mail" }))).toBeNull();
    expect(parseNeonEmail("not json")).toBeNull();
  });

  it("names the owner of a GitHub remote in both URL forms", () => {
    expect(githubOwner("https://github.com/devUgur/uguroezdamar.com.git")).toBe("devUgur");
    expect(githubOwner("git@github.com:devUgur/uguroezdamar.com.git")).toBe("devUgur");
    expect(githubOwner("https://example.com/x/y")).toBeNull();
  });

  it("reports differing and unreadable accounts apart, and never counts unreadable as a match", () => {
    const result = compareIdentities("me@example.com", [
      { service: "Neon", email: "me@example.com" },
      { service: "Cloudflare", email: "other@example.com" },
      { service: "Other", email: null },
    ]);
    expect(result.differing.map((identity) => identity.service)).toEqual(["Cloudflare"]);
    expect(result.unknown.map((identity) => identity.service)).toEqual(["Other"]);
    expect(compareIdentities(null, [{ service: "Neon", email: "me@example.com" }]).differing).toEqual([]);
  });

  it("lists only the paired nodes of the requested stage", () => {
    const directory = mkdtempSync(join(tmpdir(), "ugur-nodes-"));
    try {
      const dev = "11111111-1111-4111-8111-111111111111";
      const prod = "22222222-2222-4222-8222-222222222222";
      writeFileSync(join(directory, `${dev}.json`), JSON.stringify({ version: 1, nodeId: dev, stage: "dev" }));
      writeFileSync(join(directory, `${prod}.json`), JSON.stringify({ version: 1, nodeId: prod, stage: "prod" }));
      writeFileSync(join(directory, "33333333-3333-4333-8333-333333333333.json"), "not json");
      writeFileSync(join(directory, `${dev}.key`), "secret");
      expect(pairedNodeIds("dev", directory)).toEqual([dev]);
      expect(pairedNodeIds("prod", directory)).toEqual([prod]);
      expect(pairedNodeIds("dev", join(directory, "missing"))).toEqual([]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
