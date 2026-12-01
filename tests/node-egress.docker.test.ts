import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { createServer, type AddressInfo, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CODERS } from "../tooling/cli/src/coders/registry.ts";
import type { CoderAdapter } from "../tooling/cli/src/coders/port.ts";
import { coderArgs, ensureCoderImage } from "../tooling/cli/src/commands/node-implement.ts";
import { dockerArgs, withRegistries } from "../tooling/cli/src/commands/node-job.ts";
import { egressArgs, LOCAL_MODEL_ENV, LOCAL_MODEL_URL, openEgress, PROXY_IMAGE, REGISTRY_HOSTS, sweepEgress, type OpenEgress } from "../tooling/cli/src/egress/egress.ts";

/**
 * The network of a coder container with real containers (ADR 0042, gate 6). Needs Docker and the internet, so it runs
 * only when asked to: UGUR_DOCKER_TESTS=1 pnpm vitest run tests/node-egress.docker.test.ts
 */
const docker = (args: string[]) => {
  const run = spawnSync("docker", args, { encoding: "utf8", timeout: 300_000, windowsHide: true });
  return { code: run.status ?? 1, output: `${run.stdout}${run.stderr}` };
};

/** Like docker(), without holding up this process: the proxy's lines arrive here meanwhile. */
const dockerLive = (args: string[], timeoutMs = 120_000): Promise<{ code: number; output: string }> => new Promise((resolve) => {
  const child = spawn("docker", args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  const timer = setTimeout(() => child.kill(), timeoutMs);
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk: Buffer) => { output += chunk.toString("utf8"); });
  child.on("close", (code) => { clearTimeout(timer); resolve({ code: code ?? 1, output }); });
});

const opened = async (hosts: readonly string[]): Promise<OpenEgress> => {
  const egress = await openEgress(hosts);
  if (typeof egress === "string") throw new Error(egress);
  return egress;
};

const inside = (egress: OpenEgress, script: string) =>
  dockerLive(["run", "--rm", "--cap-drop", "ALL", ...egressArgs(egress), PROXY_IMAGE, "node", "-e", script]);

/** Dials past the proxy; prints "open" when something answers. */
const direct = (host: string, port: number) =>
  `const s=require("net").connect(${port},${JSON.stringify(host)},()=>{console.log("open");process.exit()});s.on("error",e=>{console.log("closed",e.code);process.exit()});setTimeout(()=>{console.log("closed timeout");process.exit()},4000)`;
const get = (url: string) => `fetch(${JSON.stringify(url)}).then(r=>console.log("status",r.status),e=>console.log("failed",e.cause?.code??e.message))`;

describe.skipIf(!process.env.UGUR_DOCKER_TESTS)("a container's network, for real", () => {
  let egress: OpenEgress;
  let local: Server;
  beforeAll(async () => {
    egress = await opened([...REGISTRY_HOSTS, "api.anthropic.com"]);
    local = createServer((socket) => socket.end("host"));
    await new Promise<void>((resolve) => local.listen(0, "0.0.0.0", resolve));
  });
  afterAll(async () => { local?.close(); await egress?.close(); });

  it("reaches a listed host", async () => {
    expect((await inside(egress, get("https://registry.npmjs.org/ms"))).output).toContain("status 200");
    // Any answer counts: without a key the API refuses, but it was reached.
    expect((await inside(egress, get("https://api.anthropic.com/v1/models"))).output).toMatch(/status 4\d\d/);
  });

  it("reaches no foreign host, and the owner learns which one", async () => {
    expect((await inside(egress, get("https://example.com/"))).output).toContain("failed");
    expect((await inside(egress, get("http://registry.npmjs.org/ms"))).output).not.toContain("status 200");
    expect(egress.refused()).toContain("example.com:443");
  });

  it("reaches no address and no name past the proxy", async () => {
    for (const [host, port] of [["1.1.1.1", 443], ["8.8.8.8", 53], ["registry.npmjs.org", 443]] as const) expect((await inside(egress, direct(host, port))).output, host).toContain("closed");
    expect((await inside(egress, `require("dns").lookup("example.com",(e,a)=>console.log(e?"unresolved":a))`)).output).toContain("unresolved");
  });

  it("reaches neither this machine nor other containers", async () => {
    const port = (local.address() as AddressInfo).port;
    const gateway = docker(["network", "inspect", "bridge", "--format", "{{(index .IPAM.Config 0).Gateway}}"]).output.trim();
    const own = docker(["network", "inspect", egress.network, "--format", "{{(index .IPAM.Config 0).Subnet}}"]).output.trim().replace(/\.0\/\d+$/, ".1");
    for (const host of ["host.docker.internal", "gateway.docker.internal", "192.168.65.254", gateway, own]) expect((await inside(egress, direct(host, port))).output, host).toContain("closed");
    expect((await inside(egress, get(`https://host.docker.internal:${port}/`))).output).toContain("failed");
  });

  it("lets the container of a local plan make model calls at the machine's model server and reach nothing else of it", async () => {
    // ADR 0052, addendum 2. The server listens on this machine only, as Ollama and LM Studio do by default.
    const seen: string[] = [];
    const model = createHttpServer((request, response) => { seen.push(`${request.method} ${request.url} ${request.headers.host}`); response.end("model"); });
    await new Promise<void>((resolve) => model.listen(0, "127.0.0.1", resolve));
    const port = (model.address() as AddressInfo).port;
    const run = await openEgress(REGISTRY_HOSTS, port);
    if (typeof run === "string") throw new Error(run);
    const direct_ = Object.entries(LOCAL_MODEL_ENV).flatMap(([name, value]) => ["--env", `${name}=${value}`]);
    const call = (method: string, path: string, env: string[] = direct_) =>
      dockerLive(["run", "--rm", "--cap-drop", "ALL", ...egressArgs(run), ...env, PROXY_IMAGE, "node", "-e", `fetch(${JSON.stringify(LOCAL_MODEL_URL + path)},{method:${JSON.stringify(method)}${method === "POST" ? ',body:"{}"' : ""}}).then(async r=>console.log("status",r.status,await r.text()),e=>console.log("failed",e.cause?.code??e.message))`]);
    try {
      expect((await call("POST", "/v1/messages?beta=true")).output).toContain("status 200 model");
      // Asked directly: a call sent through the proxy variables would be a CONNECT to a port that is not 443, and refused.
      expect((await call("POST", "/v1/messages", [])).output).toContain("failed");
      for (const [method, path] of [["GET", "/api/tags"], ["POST", "/api/pull"], ["DELETE", "/api/delete"], ["GET", "/"]] as const) expect((await call(method, path)).output, path).toContain("status 403");
      // The machine itself stays out of reach: only the proxy knows a way, and only for that one path.
      for (const host of ["host.docker.internal", "gateway.docker.internal"]) expect((await inside(run, direct(host, port))).output, host).toContain("closed");
      expect(seen).toEqual([`POST /v1/messages?beta=true localhost:${port}`]);
    } finally {
      model.close();
      await run.close();
    }
  });

  it("refuses a foreign site behind a listed name", async () => {
    const script = `const n=require("net"),t=require("tls");const s=n.connect(3128,"egress",()=>s.write("CONNECT registry.npmjs.org:443 HTTP/1.1\\r\\n\\r\\n"));s.once("data",()=>{const c=t.connect({socket:s,servername:"example.com",rejectUnauthorized:false},()=>console.log("open"));c.on("error",()=>console.log("closed"))});s.on("close",()=>console.log("closed"))`;
    expect((await inside(egress, script)).output).not.toContain("open");
    expect(egress.refused()).toContain("registry.npmjs.org:sni");
  });

  it.each([["npm", ["npm", "install", "--no-audit", "--no-fund"]], ["pnpm", ["pnpm", "install"]], ["yarn", ["yarn", "install", "--no-immutable"]]])("installs with %s", async (_name, argv) => {
    const folder = await mkdtemp(join(tmpdir(), "ugur-egress-"));
    try {
      const manager = argv[0] === "pnpm" ? "pnpm@10.34.2" : argv[0] === "yarn" ? "yarn@4.12.0" : undefined;
      await writeFile(join(folder, "package.json"), JSON.stringify({ name: "x", version: "1.0.0", private: true, dependencies: { ms: "2.1.3" }, ...(manager ? { packageManager: manager } : {}) }));
      const step = { name: "install", argv, timeoutSeconds: 120, network: true };
      const run = await withRegistries(step, (network) => dockerLive(dockerArgs(step, folder, `ugur-egress-test-${Date.now()}`, undefined, network)));
      expect(run, JSON.stringify(run)).toMatchObject({ code: 0 });
    } finally {
      // Symlinks made in the container cannot always be removed on Windows; the folder is temporary anyway.
      await rm(folder, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it("is gone after the run, with whatever was still in it", async () => {
    const one = await opened(REGISTRY_HOSTS);
    expect(docker(["run", "--detach", "--rm", "--network", one.network, PROXY_IMAGE, "sleep", "600"]).code).toBe(0);
    await one.close();
    expect(docker(["network", "inspect", one.network]).code).not.toBe(0);
    expect(docker(["ps", "--all", "--quiet", "--filter", `name=${one.network.replace("egress-", "egress-proxy-")}`]).output.trim()).toBe("");
  });

  const child = (script: string) => spawn(process.execPath, ["--input-type=module", "--eval", `import { openEgress } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, "../tooling/cli/src/egress/egress.ts")).href)};const e=await openEgress(["registry.npmjs.org"]);console.log(e.network);${script}`], { stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
  const firstLine = (process_: ReturnType<typeof child>) => new Promise<string>((resolve) => process_.stdout?.once("data", (chunk: Buffer) => resolve(chunk.toString("utf8").trim())));
  const ended = (process_: ReturnType<typeof child>) => new Promise<void>((resolve) => process_.once("close", () => resolve()));

  it("is gone when the process ends in the middle of a run", async () => {
    const process_ = child("process.exit(3)");
    const end = ended(process_);
    const network = await firstLine(process_);
    await end;
    expect(network).toMatch(/^ugur-egress-/);
    expect(docker(["network", "inspect", network]).code).not.toBe(0);
  });

  it("has no way out once the process was killed, and the next one removes it", async () => {
    const process_ = child("setInterval(()=>{},1000)");
    const end = ended(process_);
    const network = await firstLine(process_);
    expect(docker(["run", "--detach", "--rm", "--network", network, PROXY_IMAGE, "sleep", "600"]).code).toBe(0);
    process_.kill("SIGKILL");
    await end;
    const members = () => docker(["ps", "--all", "--format", "{{.Names}}", "--filter", `network=${network}`]).output;
    await expect.poll(() => members().includes("proxy"), { timeout: 20_000 }).toBe(false);
    expect(members().trim()).not.toBe("");
    await sweepEgress();
    expect(docker(["network", "inspect", network]).code).not.toBe(0);
    expect(docker(["network", "inspect", egress.network]).code).toBe(0);
  });
});

/**
 * With an invalid sign-in each CLI gets as far as its provider's refusal: it must speak through the proxy, only to its
 * listed hosts. Wanted hosts beyond the list are printed, they show what the CLI does on the side.
 */
describe.skipIf(!process.env.UGUR_DOCKER_TESTS)("the CLIs through the proxy", () => {
  const jwt = (claims: object) => ["e30", Buffer.from(JSON.stringify(claims)).toString("base64url"), "eA"].join(".");
  const login = JSON.stringify({ auth_mode: "chatgpt", OPENAI_API_KEY: null, last_refresh: new Date().toISOString(), tokens: { id_token: jwt({ email: "a@example.com", exp: 4_000_000_000, "https://api.openai.com/auth": { chatgpt_plan_type: "plus", chatgpt_account_id: "acc" } }), access_token: jwt({ exp: 4_000_000_000 }), refresh_token: "invalid", account_id: "acc" } });

  // A plan with a model on this machine has no provider to be refused by; its way is tested above.
  it.each(Object.values(CODERS).filter((adapter) => adapter.credential.kind !== "local").map((adapter) => [adapter.label, adapter] as [string, CoderAdapter]))("%s", async (_label, adapter) => {
    expect(await ensureCoderImage(adapter, () => undefined)).toBeNull();
    const egress = await opened([...adapter.hosts, ...REGISTRY_HOSTS]);
    const folder = await mkdtemp(join(tmpdir(), "ugur-egress-cli-"));
    const state = await mkdtemp(join(tmpdir(), "ugur-egress-state-"));
    try {
      const { credential } = adapter;
      if (credential.kind === "file") await writeFile(join(state, credential.file), login);
      const value = credential.kind === "file" ? credential.directory : adapter.id === "claude" ? `sk-ant-oat01-${"x".repeat(90)}` : adapter.id === "zai" ? `${"0123456789abcdef".repeat(2)}.Invented00000000` : `github_pat_${"x".repeat(60)}`;
      const session = { env: {}, mounts: ["--env", `${credential.variable}=${value}`, ...(credential.kind === "file" ? ["--mount", `type=bind,source=${state},target=${credential.directory}`] : [])] };
      const args = coderArgs(folder, `ugur-egress-cli-${adapter.id}-${Date.now()}`, "1000:1000", adapter, session, adapter.command("small"), egress);
      const run = await new Promise<string>((resolve) => {
        const child = spawn("docker", args, { windowsHide: true });
        let output = "";
        for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk: Buffer) => { output += chunk.toString("utf8"); });
        const timer = setTimeout(() => child.kill(), 100_000);
        child.on("close", () => { clearTimeout(timer); resolve(output); });
        child.stdin.end("Antworte nur mit OK.");
      });
      console.log(`${adapter.id}: ${run.slice(-1_500)}\nrefused: ${egress.refused().join(", ") || "-"}`);
      // The provider's own words, not a network error: the request arrived.
      expect(run).toMatch(/401|403|invalid|unauthorized|authentication|log ?in|sign in|bad credentials/i);
      expect(run).not.toMatch(/ENOTFOUND|EAI_AGAIN|getaddrinfo|dns error/i);
    } finally {
      await egress.close();
      for (const path of [folder, state]) await rm(path, { recursive: true, force: true }).catch(() => undefined);
    }
  }, 900_000);
});
