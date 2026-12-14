import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CLIENT_PATH, copyState, installClient, targetFolder } from "../tooling/cli/src/commands/vars-client.ts";
import { apiOf, daysLeft, projectOf, readNames, readVariables, stageOf, storeToken, tokenFor, VarsError } from "../tooling/vars-client/ugur-vars.mjs";

/** ADR 0078: one file that reads a stage's variables with a read token and starts a command with them. */

const CLIENT = resolve("tooling/vars-client/ugur-vars.mjs");
const DEV = `ugvar_${"a".repeat(64)}`;
const PROD = `ugvar_${"b".repeat(64)}`;
/** A development token three days before it runs out. */
const SOON = `ugvar_${"d".repeat(64)}`;
const MARKER = "wert-nur-im-kindprozess-41c7";

let server: Server;
let api = "";
let folder = "";
const seen: string[] = [];

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "ugur-vars-"));
  server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    seen.push(`${request.method} ${url.pathname}${url.search}`);
    const token = request.headers.authorization?.replace("Bearer ", "");
    const stage = token === DEV || token === SOON ? "development" : token === PROD ? "production" : null;
    response.setHeader("content-type", "application/json");
    if (!url.pathname.endsWith("/api/variables/export") || !stage) {
      response.statusCode = 401;
      return response.end(JSON.stringify({ error: "Token ungültig, widerrufen oder abgelaufen." }));
    }
    const variables = { DATABASE_URL: MARKER, SITE_URL: "https://example.test", "not a name": "x" };
    const expiresAt = token === SOON ? Math.floor(Date.now() / 1000) + 3 * 86_400 + 600 : undefined;
    response.end(JSON.stringify(url.searchParams.get("names") === "1" ? { project: "demo", stage, expiresAt, names: Object.keys(variables).sort() } : { project: "demo", stage, expiresAt, variables }));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((done) => server.close(done));
  rmSync(folder, { recursive: true, force: true });
});

/** The client as another repository starts it: its own process. */
function client(args: string[], env: Record<string, string> = {}, input?: string): Promise<{ code: number; out: string; err: string }> {
  return new Promise((done) => {
    const child = spawn(process.execPath, [CLIENT, ...args], { env: { PATH: process.env.PATH ?? "", SystemRoot: process.env.SystemRoot ?? "", UGUR_API_URL: api, UGUR_VARS_TOKEN_FILE: join(folder, "tokens.json"), ...env }, cwd: folder });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (err += chunk));
    child.on("close", (code) => done({ code: code ?? 1, out, err }));
    child.stdin.end(input ?? "");
  });
}

const PRINT = ["-e", "process.stdout.write(JSON.stringify({ db: process.env.DATABASE_URL === process.argv[1], site: process.env.SITE_URL, token: Object.keys(process.env).filter((k) => k.startsWith('UGUR_VARS_TOKEN') && k !== 'UGUR_VARS_TOKEN_FILE') }))", MARKER];

describe("the vault's client for other repositories (ADR 0078)", () => {
  it("starts a command with the stage's variables, and without the token", async () => {
    const result = await client(["run", "dev", "--project", "demo", "--", process.execPath, ...PRINT], { UGUR_VARS_TOKEN_DEVELOPMENT: DEV });
    expect(result.err).toBe("");
    expect(JSON.parse(result.out)).toEqual({ db: true, site: "https://example.test", token: [] });
    expect(result.code).toBe(0);
  });

  it("passes the command's exit code on and prints no value itself", async () => {
    const result = await client(["run", "development", "--", process.execPath, "-e", "process.exit(7)"], { UGUR_VARS_TOKEN: DEV });
    expect(result.code).toBe(7);
    expect(result.out + result.err).not.toContain(MARKER);
  });

  it("refuses a token of another stage before anything starts", async () => {
    const result = await client(["run", "dev", "--", process.execPath, ...PRINT], { UGUR_VARS_TOKEN: PROD });
    expect(result.code).toBe(1);
    expect(result.out).toBe("");
    expect(result.err).toContain("Das Token gilt für production, verlangt ist development.");
  });

  it("keeps a token in the user's own file and uses it from there", async () => {
    const env = { UGUR_PROJECT: "demo" };
    expect((await client(["names", "prod"], env)).err).toMatch(/Kein Lese-Token für demo \(production\)/);
    const login = await client(["login", "prod"], env, `${PROD}\n`);
    expect(login.code).toBe(0);
    expect(login.out).not.toContain(PROD);
    const names = await client(["names", "prod"], env);
    expect(names.out).toBe("demo, production: 3 Variablen\n  DATABASE_URL\n  SITE_URL\n  not a name\n");
    expect(seen.at(-1)).toBe("GET /api/variables/export?names=1");
    expect((await client(["login", "prod"], env, "kein-token")).err).toContain("kein Lese-Token");
    expect((await client(["logout", "prod"], env)).code).toBe(0);
    expect((await client(["names", "prod"], env)).code).toBe(1);
  });

  it("says what is wrong without a token, with a bad one, and for an unknown stage", async () => {
    expect((await client(["run", "staging", "--", "node"])).code).toBe(1);
    expect((await client(["run", "dev"], { UGUR_VARS_TOKEN: DEV })).err).toContain("Welcher Befehl?");
    const bad = await client(["run", "dev", "--", process.execPath, "-v"], { UGUR_VARS_TOKEN: `ugvar_${"c".repeat(64)}` });
    expect(bad).toMatchObject({ code: 1, out: "", err: "✗ Das Lese-Token ist ungültig, widerrufen oder abgelaufen.\n" });
    expect((await client(["run", "dev", "--", process.execPath, "-v"], { UGUR_VARS_TOKEN: DEV, UGUR_API_URL: "http://example.com" })).err).toContain("https");
  });

  it("is usable from a project's own tooling", async () => {
    const path = join(folder, "module-tokens.json");
    storeToken({ api, project: "demo", stage: "development", token: DEV, path });
    expect(readFileSync(path, "utf8")).toContain(DEV);
    expect(tokenFor({ api, project: "demo", stage: "development", env: {}, path })).toMatchObject({ token: DEV, source: "Token-Datei" });
    expect(tokenFor({ api, project: "other", stage: "development", env: {}, path })).toBeNull();
    expect(tokenFor({ api, project: null, stage: "development", env: { UGUR_VARS_TOKEN_DEVELOPMENT: DEV }, path })).toMatchObject({ source: "Umgebung" });
    expect((await readVariables({ stage: "development", project: "demo", api, env: {}, path })).variables.DATABASE_URL).toBe(MARKER);
    expect((await readNames({ stage: "development", project: "demo", api, env: {}, path })).names).toContain("SITE_URL");
    await expect(readVariables({ stage: "production", project: "demo", api, env: {}, path })).rejects.toBeInstanceOf(VarsError);
    expect([stageOf("dev"), stageOf("prod"), stageOf("preview"), stageOf("all"), stageOf(undefined)]).toEqual(["development", "production", "preview", null, null]);
    expect(apiOf("https://api.example.test/x")).toBe("https://api.example.test");
    expect(() => apiOf("ftp://x")).toThrow(VarsError);
  });

  it("says in time that the token runs out, beside the command's own output", async () => {
    expect(daysLeft(Math.floor(Date.now() / 1000) + 3 * 86_400 + 600)).toBe(3);
    expect(daysLeft(1)).toBe(0);
    expect(daysLeft(undefined)).toBeNull();
    const calm = await client(["names", "dev"], { UGUR_VARS_TOKEN: DEV });
    expect(calm.err).toBe("");
    const soon = await client(["run", "dev", "--", process.execPath, "-e", "process.stdout.write('ok')"], { UGUR_VARS_TOKEN: SOON });
    expect(soon).toMatchObject({ code: 0, out: "ok", err: "Hinweis: Das Lese-Token für demo (development) läuft in 3 Tagen ab. Erneuern: pnpm ugur vars token renew.\n" });
  });

  it("finds the project in the repository's manifest", () => {
    const repo = join(folder, "repo");
    mkdirSync(join(repo, ".github"), { recursive: true });
    mkdirSync(join(repo, "apps", "web"), { recursive: true });
    writeFileSync(join(repo, ".github", "platform.json"), JSON.stringify({ project: "VRL", apps: [] }));
    expect(projectOf(join(repo, "apps", "web"))).toBe("VRL");
  });

  it("is copied into another checkout, and a copy knows whether it is current", () => {
    const repo = join(folder, "checkout");
    mkdirSync(join(repo, ".git"), { recursive: true });
    expect(targetFolder(repo)).toEqual({ folder: repo });
    expect(targetFolder(resolve("."))).toHaveProperty("error");
    expect(targetFolder(resolve("apps"))).toHaveProperty("error");
    expect(targetFolder(folder)).toHaveProperty("error");
    expect(copyState(repo)).toBe("missing");
    const written = installClient(repo);
    expect(written).toBe(join(repo, CLIENT_PATH));
    expect(copyState(repo)).toBe("current");
    writeFileSync(written, readFileSync(written, "utf8").replaceAll("\n", "\r\n"));
    expect(copyState(repo)).toBe("current");
    writeFileSync(written, `${readFileSync(written, "utf8")}// changed\n`);
    expect(copyState(repo)).toBe("outdated");
  });

  it("has no dependency and writes no value", () => {
    const source = readFileSync(CLIENT, "utf8");
    const imports = [...source.matchAll(/from "([^"]+)"/g)].map((match) => match[1]);
    expect(imports.every((name) => name?.startsWith("node:"))).toBe(true);
    // The only file it writes is the token file; the only line it prints about variables holds names.
    expect(source.match(/writeFileSync\(/g)).toHaveLength(1);
    expect(source).not.toMatch(/console\.\w+\([^)]*variables/);
  });
});
