import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { hostname, platform } from "node:os";
import { processAlive } from "../lib/process-alive.ts";

/**
 * A network of its own for one container run (ADR 0042, gate 6): an internal Docker network without a way out and
 * without an address of this machine, plus one proxy container (proxy.ts) that also stands in the open network. What
 * runs inside reaches only the listed hosts, and only through the proxy.
 */
export const PROXY_IMAGE = "node:24-bookworm-slim";
const ALIAS = "egress";
const PORT = 3128;
/**
 * Where the container of a local plan finds its model (ADR 0052, addendum 3): the proxy itself, which passes model
 * calls on to the model server on this machine and nothing else (proxy.ts). Asked directly, not through a proxy.
 */
export const LOCAL_MODEL_URL = `http://${ALIAS}:${PORT}`;
export const LOCAL_MODEL_ENV = { ANTHROPIC_BASE_URL: LOCAL_MODEL_URL, NO_PROXY: ALIAS, no_proxy: ALIAS };
const LABEL = "ugur.egress";
const START_TIMEOUT_MS = 180_000;

/**
 * Where packages come from: npm and Yarn, PyPI, and Go's module proxy with its checksum database. Package managers
 * only; no release downloads, no git hosts. Go fetches a newer toolchain as a module from its proxy, too.
 */
export const REGISTRY_HOSTS = ["registry.npmjs.org", "registry.yarnpkg.com", "repo.yarnpkg.com", "pypi.org", "files.pythonhosted.org", "proxy.golang.org", "sum.golang.org"] as const;

/** The network a container gets. Without one it has none at all. */
export interface Egress {
  network: string;
  env: Record<string, string>;
}

export interface OpenEgress extends Egress {
  /** The targets the proxy refused so far, each once. */
  refused(): string[];
  /** Removes the proxy and the network, and whatever container is still in it. */
  close(): Promise<void>;
}

/** Programs read different names for the same thing; Node's own fetch needs to be told to look at all. */
export function proxyEnv(url = `http://${ALIAS}:${PORT}`): Record<string, string> {
  return {
    HTTPS_PROXY: url, https_proxy: url, HTTP_PROXY: url, http_proxy: url, NO_PROXY: "", no_proxy: "",
    NODE_USE_ENV_PROXY: "1", YARN_HTTPS_PROXY: url, YARN_HTTP_PROXY: url,
  };
}

export function egressArgs(egress?: Egress): string[] {
  if (!egress) return ["--network", "none"];
  return ["--network", egress.network, ...Object.entries(egress.env).flatMap(([name, value]) => ["--env", `${name}=${value}`])];
}

/** `internal`: no route out. `isolated`: no address of this machine in it either, or its services would be reachable. */
export function networkArgs(network: string, owner: string): string[] {
  return ["network", "create", "--internal", "--ipv6=false", "--opt", "com.docker.network.bridge.gateway_mode_ipv4=isolated", "--label", `${LABEL}=${owner}`, network];
}

export function proxyArgs(network: string, container: string, owner: string, hosts: readonly string[], source: string, local?: number): string[] {
  return [
    "run", "--rm", "--interactive", "--name", container, "--label", `${LABEL}=${owner}`,
    "--network", "bridge", "--network", `name=${network},alias=${ALIAS}`,
    // Only the proxy of a local plan learns a name for this machine; Docker Desktop knows it anyway, the Linux engine not.
    ...(local ? ["--add-host", "host.docker.internal:host-gateway"] : []),
    "--cpus", "1", "--memory", "256m", "--pids-limit", "64",
    "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--read-only", "--user", "65534:65534",
    PROXY_IMAGE, "node", "--input-type=module-typescript", "--eval", `${source}\nserve(process.argv.slice(1), ${PORT}${local ? `, ${Math.floor(local)}` : ""});`, ...hosts,
  ];
}

const ownerPrefix = `${platform()}:${hostname().replace(/[^A-Za-z0-9.-]/g, "-")}:`;
const CONTAINER_ID = /^[0-9a-f]{12,64}$/;
const containerIds = (output: string): string[] => output.split(/\s+/).filter((id) => CONTAINER_ID.test(id));

function docker(args: string[], timeoutMs = 30_000): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    const child = spawn("docker", args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true, timeout: timeoutMs });
    let output = "";
    const append = (chunk: Buffer) => { output = (output + chunk.toString("utf8")).slice(-20_000); };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.on("error", (error) => append(Buffer.from(error.message)));
    child.on("close", (code) => resolve({ code: code ?? 1, output: output.trim() }));
  });
}

const membersArgs = (network: string): string[] => ["ps", "--all", "--quiet", "--filter", `network=${network}`];

/** Every container in a network goes first: a network with members cannot be removed. */
async function removeNetwork(network: string, proxy?: string): Promise<void> {
  const members = containerIds((await docker(membersArgs(network))).output);
  await docker(["rm", "--force", ...members, ...(proxy ? [proxy] : [])]);
  await docker(["network", "rm", network]);
}

/** The networks this process has open with their proxies, for the ways out that cannot wait. */
const open = new Map<string, string>();
let hooked = false;

function removeAllNow(): void {
  const now = (args: string[]) => spawnSync("docker", args, { encoding: "utf8", timeout: 10_000, windowsHide: true }).stdout ?? "";
  for (const [network, proxy] of open) {
    now(["rm", "--force", proxy, ...containerIds(now(membersArgs(network)))]);
    now(["network", "rm", network]);
  }
  open.clear();
}

function hook(): void {
  if (hooked) return;
  hooked = true;
  process.once("exit", removeAllNow);
  for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]] as const) {
    // First in line, so another handler still counts: it decides when the process ends. Alone, a signal would skip "exit".
    process.prependListener(signal, () => { if (process.listenerCount(signal) === 1) process.exit(code); });
  }
}

/** Removes what a crashed process of this machine left. Nothing of a living one is touched. */
export async function sweepEgress(): Promise<void> {
  const listed = await docker(["network", "ls", "--filter", `label=${LABEL}`, "--format", `{{.Name}}\t{{.Label "${LABEL}"}}`]);
  if (listed.code !== 0) return;
  for (const line of listed.output.split("\n")) {
    const [network = "", owner = ""] = line.trim().split("\t");
    const pid = owner.startsWith(ownerPrefix) ? Number(owner.slice(ownerPrefix.length)) : 0;
    if (/^ugur-egress-[0-9a-f]{16}$/.test(network) && pid > 0 && !processAlive(pid)) await removeNetwork(network);
  }
}

/**
 * Opens a network for one run. A string is the reason it could not; a run without its network does not start.
 * `local`: the port of the model server on this machine that model calls are passed on to.
 */
export async function openEgress(hosts: readonly string[], local?: number): Promise<OpenEgress | string> {
  const id = randomBytes(8).toString("hex");
  const network = `ugur-egress-${id}`;
  const proxy = `ugur-egress-proxy-${id}`;
  const owner = `${ownerPrefix}${process.pid}`;
  await sweepEgress();
  hook();
  open.set(network, proxy);
  const created = await docker(networkArgs(network, owner));
  if (created.code !== 0) {
    open.delete(network);
    return `Das abgeschottete Netz ließ sich nicht anlegen (nötig: Docker Engine 28 oder neuer): ${created.output.slice(-300)}`;
  }

  const source = readFileSync(new URL("./proxy.ts", import.meta.url), "utf8");
  const child = spawn("docker", proxyArgs(network, proxy, owner, hosts, source, local), { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  const refused = new Set<string>();
  const close = async () => {
    child.stdin.end();
    await removeNetwork(network, proxy);
    open.delete(network);
  };
  const problem = await new Promise<string | null>((resolve) => {
    let partial = "";
    let errors = "";
    const settle = (value: string | null) => { clearTimeout(timer); resolve(value); };
    const timer = setTimeout(() => settle("Der Netz-Proxy ist nicht rechtzeitig gestartet."), START_TIMEOUT_MS);
    child.stdout.on("data", (chunk: Buffer) => {
      const lines = (partial + chunk.toString("utf8")).slice(-4_000).split("\n");
      partial = lines.pop() ?? "";
      for (const line of lines) {
        if (line.trim() === "ready") settle(null);
        else if (line.startsWith("refused ") && refused.size < 20) refused.add(line.slice(8).trim().slice(0, 120));
      }
    });
    child.stderr.on("data", (chunk: Buffer) => { errors = (errors + chunk.toString("utf8")).slice(-2_000); });
    child.stdin.on("error", () => undefined);
    child.on("error", (error) => settle(`Der Netz-Proxy ließ sich nicht starten: ${error.message}`));
    child.on("close", () => settle(`Der Netz-Proxy ließ sich nicht starten: ${errors.trim().slice(-300)}`));
  });
  if (problem) {
    await close();
    return problem;
  }
  return { network, env: proxyEnv(), refused: () => [...refused], close };
}

/** What a run wanted to reach and could not, as one line for the owner; empty when nothing was refused. */
export function refusedLine(egress: Pick<OpenEgress, "refused">): string {
  const targets = egress.refused();
  return targets.length ? `Vom Netz des Containers abgelehnt: ${targets.join(", ")}` : "";
}
