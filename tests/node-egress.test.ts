import { readFileSync } from "node:fs";
import { createServer as createHttpServer, type Server } from "node:http";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";
import { stripTypeScriptTypes } from "node:module";
import { PassThrough } from "node:stream";
import { connect as tlsConnect } from "node:tls";
import { afterEach, describe, expect, it } from "vitest";
import { CODERS } from "../tooling/cli/src/coders/registry.ts";
import { coderArgs } from "../tooling/cli/src/commands/node-implement.ts";
import { dockerArgs, withRegistries } from "../tooling/cli/src/commands/node-job.ts";
import { egressArgs, LOCAL_MODEL_ENV, networkArgs, proxyArgs, proxyEnv, refusedLine, REGISTRY_HOSTS } from "../tooling/cli/src/egress/egress.ts";
import { allowedHost, clientHelloName, createProxy, isPublicAddress, type ProxyOptions } from "../tooling/cli/src/egress/proxy.ts";

/** ADR 0042, gate 6: a container reaches its listed hosts through the proxy and nothing else. */
const EGRESS = { network: "ugur-egress-0123456789abcdef", env: proxyEnv() };
const servers: { close(): unknown }[] = [];
afterEach(() => { for (const server of servers.splice(0)) server.close(); });

const listen = (server: Server | ReturnType<typeof createServer>): Promise<number> =>
  new Promise((resolve) => { servers.push(server); server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)); });

/** What a TLS client really sends first, with this server name. */
function hello(servername: string): Promise<Buffer> {
  return new Promise((resolve) => {
    const wire = new PassThrough();
    wire.once("data", (chunk: Buffer) => resolve(chunk));
    tlsConnect({ socket: wire as unknown as Socket, servername: servername || undefined, rejectUnauthorized: false }).on("error", () => undefined);
  });
}

/** A proxy whose way out ends in a server here that answers everything with "upstream". */
async function proxy(options: Partial<ProxyOptions> = {}) {
  const received: Buffer[] = [];
  const upstream = await listen(createServer((socket) => {
    socket.on("error", () => undefined);
    socket.on("data", (chunk) => { received.push(chunk); socket.write("upstream"); });
  }));
  const refused: string[] = [];
  const dialled: string[] = [];
  const port = await listen(createProxy({
    hosts: ["api.example.com"], refused: (target) => refused.push(target), resolve: async () => ["93.184.216.34"],
    dial: (address) => { dialled.push(address); return connect(upstream, "127.0.0.1"); }, ...options,
  }));
  return { port, refused, dialled, received };
}

/** Sends a request line, then what follows the proxy's answer; gives back everything until the end or a pause. */
function talk(port: number, first: string, then?: Buffer[]): Promise<string> {
  return new Promise((resolve) => {
    let answer = "";
    const socket = connect(port, "127.0.0.1", () => socket.write(first));
    const done = () => { socket.destroy(); resolve(answer); };
    socket.on("data", (chunk) => {
      answer += chunk.toString("latin1");
      const parts = then;
      then = undefined;
      if (parts && answer.includes("200")) parts.forEach((part, index) => setTimeout(() => socket.write(part), index * 30));
      if (answer.includes("upstream")) done();
    });
    socket.on("close", done);
    socket.on("error", done);
    setTimeout(done, 1_500);
  });
}

const CONNECT = (target: string) => `CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`;

describe("what the proxy lets through", () => {
  it("is a listed host on port 443 by its exact name", () => {
    const hosts = new Set(["api.example.com", "127.0.0.1"]);
    expect(allowedHost("api.example.com:443", hosts)).toBe("api.example.com");
    expect(allowedHost("API.example.com:443", hosts)).toBe("api.example.com");
    for (const target of ["api.example.com:80", "api.example.com", "api.example.com.:443", "evil.api.example.com:443", "api.example.com.evil.net:443", "api.example.com@evil.net:443", "127.0.0.1:443", "[::1]:443", "1.1.1.1:443", "2130706433:443", ""]) {
      expect(allowedHost(target, hosts), target).toBeNull();
    }
  });

  it("never an address of this machine or its networks", () => {
    for (const address of ["127.0.0.1", "10.1.2.3", "172.17.0.1", "192.168.65.254", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::1", "fd00::1", "host"]) expect(isPublicAddress(address), address).toBe(false);
    expect(isPublicAddress("93.184.216.34")).toBe(true);
  });

  it("passes the client's bytes on unchanged, also when they come in pieces", async () => {
    const { port, dialled, received, refused } = await proxy();
    const bytes = await hello("api.example.com");
    expect(await talk(port, CONNECT("api.example.com:443"), [bytes.subarray(0, 3), bytes.subarray(3, 90), bytes.subarray(90)])).toContain("upstream");
    expect(dialled).toEqual(["93.184.216.34"]);
    expect(Buffer.concat(received).equals(bytes)).toBe(true);
    expect(refused).toEqual([]);
  });

  it("refuses foreign hosts, addresses, other ports and plain HTTP without dialling", async () => {
    const { port, dialled, refused } = await proxy();
    for (const target of ["evil.example.net:443", "1.1.1.1:443", "api.example.com:22"]) expect(await talk(port, CONNECT(target))).toContain("403");
    expect(await talk(port, "GET http://api.example.com/ HTTP/1.1\r\nHost: api.example.com\r\n\r\n")).toContain("403");
    expect(dialled).toEqual([]);
    expect(refused).toEqual(["evil.example.net:443", "1.1.1.1:443", "api.example.com:22", "http:api.example.com"]);
  });

  it("refuses a listed host whose TLS names another one, hides it or is no TLS", async () => {
    const { port, dialled, refused } = await proxy();
    for (const first of [await hello("evil.example.net"), await hello(""), Buffer.from("SSH-2.0-x\r\n")]) {
      expect(await talk(port, CONNECT("api.example.com:443"), [first])).not.toContain("upstream");
    }
    expect(dialled).toEqual([]);
    expect(refused).toEqual(Array(3).fill("api.example.com:sni"));
  });

  it("refuses a listed host whose name leads into a private network", async () => {
    const { port, dialled, refused } = await proxy({ resolve: async () => ["93.184.216.34", "192.168.65.254"] });
    await talk(port, CONNECT("api.example.com:443"), [await hello("api.example.com")]);
    expect(dialled).toEqual([]);
    expect(refused).toEqual(["api.example.com:dns"]);
  });
});

describe("the model server on the machine itself", () => {
  /** A model server here, and a proxy that may pass model calls on to it. */
  async function local(options: { down?: boolean } = {}) {
    const seen: { line: string; host: string | undefined; proxy: string | undefined; body: string }[] = [];
    const server = createHttpServer((request, response) => {
      let body = "";
      request.on("data", (chunk: Buffer) => { body += chunk.toString("utf8"); });
      request.on("end", () => {
        seen.push({ line: `${request.method} ${request.url}`, host: request.headers.host, proxy: request.headers["proxy-connection"] as string | undefined, body });
        response.writeHead(200, { "content-type": "text/event-stream" });
        response.write("event: message_start\n\n");
        response.end("event: message_stop\n\n");
      });
    });
    const upstream = await listen(server);
    if (options.down) server.close();
    const refused: string[] = [];
    const port = await listen(createProxy({ hosts: [], refused: (target) => refused.push(target), local: { port: upstream, host: "127.0.0.1" } }));
    const ask = (method: string, path: string, body?: string) =>
      fetch(`http://127.0.0.1:${port}${path}`, { method, ...(body ? { body, headers: { "content-type": "application/json", authorization: "Bearer ollama" } } : {}) }).then(async (response) => ({ status: response.status, text: await response.text() }));
    return { ask, seen, refused, port, upstream };
  }

  it("gets the model calls of a local plan, as from its own machine, and the answer streams back", async () => {
    const { ask, seen, upstream, port } = await local();
    expect(await ask("POST", "/v1/messages?beta=true", '{"model":"qwen3-coder:30b"}')).toEqual({ status: 200, text: "event: message_start\n\nevent: message_stop\n\n" });
    expect(await ask("POST", "/v1/messages/count_tokens", "{}")).toMatchObject({ status: 200 });
    // A client that speaks to the proxy in a proxy's way names the whole address; the target stays the model server.
    expect(await talk(port, `POST http://egress:3128/v1/messages HTTP/1.1\r\nHost: egress:3128\r\nProxy-Connection: keep-alive\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}`)).toContain("200");
    expect(seen.map((request) => request.line)).toEqual(["POST /v1/messages?beta=true", "POST /v1/messages/count_tokens", "POST /v1/messages"]);
    expect(seen[0]).toMatchObject({ host: `localhost:${upstream}`, body: '{"model":"qwen3-coder:30b"}' });
    expect(seen[2]?.proxy).toBeUndefined();
  });

  it("gets nothing else: no model list, no pulling or deleting, no other method or path", async () => {
    const { ask, seen, refused } = await local();
    for (const [method, path] of [["GET", "/api/tags"], ["POST", "/api/pull"], ["DELETE", "/api/delete"], ["GET", "/v1/messages"], ["POST", "/v1/models"], ["POST", "/v1/messages/../../api/pull"]] as const) {
      expect((await ask(method, path, method === "GET" ? undefined : "{}")).status, `${method} ${path}`).toBe(403);
    }
    expect(seen).toEqual([]);
    expect(refused).toHaveLength(6);
  });

  it("is out of reach for every other run, and a server that is gone is said, not hidden", async () => {
    const { port } = await proxy();
    expect((await fetch(`http://127.0.0.1:${port}/v1/messages`, { method: "POST", body: "{}" })).status).toBe(403);
    const down = await local({ down: true });
    expect((await down.ask("POST", "/v1/messages", "{}")).status).toBe(502);
    expect(down.refused).toEqual([`local:${down.upstream}`]);
  });
});

describe("the server name of a ClientHello", () => {
  /** Puts one more extension in front, and corrects the lengths around it. */
  const withExtension = (bytes: Buffer, type: number, body: Buffer): Buffer => {
    let at = 5 + 4 + 2 + 32;
    at += 1 + bytes.readUInt8(at);
    at += 2 + bytes.readUInt16BE(at);
    at += 1 + bytes.readUInt8(at);
    const head = Buffer.alloc(4);
    head.writeUInt16BE(type, 0);
    head.writeUInt16BE(body.length, 2);
    const size = 4 + body.length;
    const next = Buffer.concat([bytes.subarray(0, at + 2), head, body, bytes.subarray(at + 2)]);
    next.writeUInt16BE(bytes.readUInt16BE(at) + size, at);
    next.writeUInt16BE(bytes.readUInt16BE(3) + size, 3);
    next.writeUIntBE(bytes.readUIntBE(6, 3) + size, 6, 3);
    return next;
  };

  it("is read whole or not at all", async () => {
    const bytes = await hello("api.example.com");
    expect(clientHelloName(bytes)).toBe("api.example.com");
    for (let length = 0; length < bytes.length; length += 1) expect(clientHelloName(bytes.subarray(0, length))).toBe("more");
    for (let at = 0; at < bytes.length; at += 1) {
      const broken = Buffer.from(bytes);
      broken[at] = 0xff;
      expect(() => clientHelloName(broken)).not.toThrow();
    }
  });

  it("is no name with encrypted client hello or with two names", async () => {
    const bytes = await hello("api.example.com");
    expect(clientHelloName(withExtension(bytes, 0xaaaa, Buffer.alloc(3)))).toBe("api.example.com");
    expect(clientHelloName(withExtension(bytes, 0xfe0d, Buffer.alloc(8)))).toBeNull();
    const name = Buffer.from("evil.example.net");
    const list = Buffer.from([0, name.length + 3, 0, 0, name.length]);
    expect(clientHelloName(withExtension(bytes, 0x0000, Buffer.concat([list, name])))).toBeNull();
  });
});

describe("the network of a container", () => {
  it("is internal, without an address of the machine, and never the open one", () => {
    expect(networkArgs("n", "o")).toEqual(expect.arrayContaining(["--internal", "--ipv6=false", "com.docker.network.bridge.gateway_mode_ipv4=isolated"]));
    const install = dockerArgs({ name: "install", argv: ["npm", "ci"], timeoutSeconds: 10, network: true }, "/w", "c", "1000:1000", EGRESS);
    expect(install).toEqual(expect.arrayContaining(["--network", EGRESS.network, "HTTPS_PROXY=http://egress:3128", "NODE_USE_ENV_PROXY=1"]));
    for (const adapter of Object.values(CODERS)) {
      const args = coderArgs("/w", "c", "1000:1000", adapter, { env: {}, mounts: [] }, [], EGRESS);
      expect(args.filter((arg, index) => args[index - 1] === "--network")).toEqual([EGRESS.network]);
    }
  });

  it("is missing when nothing was opened, also for a step that wants one", () => {
    expect(egressArgs()).toEqual(["--network", "none"]);
    for (const network of [true, false]) expect(dockerArgs({ name: "install", argv: ["npm", "ci"], timeoutSeconds: 10, network }, "/w", "c", "1000:1000", network ? undefined : EGRESS)).toEqual(expect.arrayContaining(["--network", "none"]));
    expect(coderArgs("/w", "c", "1000:1000", CODERS.claude, { env: {}, mounts: [] }, [])).toEqual(expect.arrayContaining(["--network", "none"]));
  });

  it("is not opened for a step without network", async () => {
    expect(await withRegistries({ network: false }, async (egress) => ({ code: 0, output: String(egress) }))).toEqual({ code: 0, output: "undefined" });
  });

  it("has a proxy that gets nothing but the hosts", () => {
    const args = proxyArgs("n", "p", "o", ["api.example.com"], "SOURCE");
    expect(args).toEqual(expect.arrayContaining(["--interactive", "--rm", "--read-only", "--cap-drop", "ALL", "name=n,alias=egress"]));
    expect(args).not.toContain("--mount");
    expect(args).not.toContain("--env");
    expect(args.slice(-2)).toEqual(["SOURCE\nserve(process.argv.slice(1), 3128);", "api.example.com"]);
  });

  it("has a proxy whose script runs on its own and fits a Windows command line", () => {
    const source = readFileSync(new URL("../tooling/cli/src/egress/proxy.ts", import.meta.url), "utf8");
    expect(() => stripTypeScriptTypes(source)).not.toThrow();
    expect([...source.matchAll(/from "([^"]+)"/g)].every(([, module]) => module?.startsWith("node:"))).toBe(true);
    expect(source.length).toBeLessThan(20_000);
  });

  it("lists exact names only, and no registry reaches a CLI's host", () => {
    for (const adapter of Object.values(CODERS)) {
      // A plan whose model runs on the machine itself has no provider and so no host at all; the platform's models
      // are reached at the platform's own address, which the job names (D2).
      expect(adapter.hosts.length > 0).toBe(adapter.credential.kind !== "local" && adapter.credential.kind !== "job");
      for (const host of adapter.hosts) {
        expect(allowedHost(`${host}:443`, new Set(adapter.hosts))).toBe(host);
        expect(REGISTRY_HOSTS as readonly string[]).not.toContain(host);
      }
    }
  });

  it("has a proxy that knows the machine only for a local plan, and then one port of it", () => {
    const args = proxyArgs("n", "p", "o", [], "SOURCE", 11434);
    expect(args).toEqual(expect.arrayContaining(["--add-host", "host.docker.internal:host-gateway"]));
    expect(args.at(-1)).toBe("SOURCE\nserve(process.argv.slice(1), 3128, 11434);");
    for (const flag of ["--mount", "--env", "--publish"]) expect(args).not.toContain(flag);
    expect(proxyArgs("n", "p", "o", ["api.example.com"], "SOURCE")).not.toContain("--add-host");
    // The container of a local plan asks the proxy itself, and its model calls are not sent through a proxy again.
    const coder = coderArgs("/w", "c", "1000:1000", CODERS.ollama, { env: {}, mounts: [] }, [], EGRESS);
    expect(coder).toEqual(expect.arrayContaining(["ANTHROPIC_BASE_URL=http://egress:3128", "NO_PROXY=egress"]));
    expect(coder).not.toContain("--add-host");
    expect(coder.lastIndexOf("NO_PROXY=egress")).toBeGreaterThan(coder.indexOf("NO_PROXY="));
    expect(LOCAL_MODEL_ENV.ANTHROPIC_BASE_URL).toBe("http://egress:3128");
  });

  it("names what it refused for the owner", () => {
    expect(refusedLine({ refused: () => [] })).toBe("");
    expect(refusedLine({ refused: () => ["evil.example.net:443"] })).toBe("Vom Netz des Containers abgelehnt: evil.example.net:443");
  });
});
