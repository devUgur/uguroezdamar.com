import { lookup } from "node:dns/promises";
import { createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { BlockList, connect, isIP, type Socket } from "node:net";

/**
 * The only way out of a coder container (ADR 0042, gate 6). It answers CONNECT to port 443 of a listed host and nothing
 * else: no plain HTTP, no addresses, no other port. TLS passes through unopened; only the server name a client sends in
 * the clear is compared with the host it asked for, because a CDN would otherwise serve a foreign site on a listed name.
 *
 * This file runs inside a container as one script (egress.ts sends its text): only node: imports.
 *
 * One exception, only for a run whose model lives on the machine itself (ADR 0052, addendum 2): a model call in the
 * Anthropic format is passed on to the model server's port on the host. Nothing else of that server and nothing else
 * of the machine is reachable; the model list, pulling or deleting models stay out.
 */
const MAX_TUNNELS = 256;
const MAX_HELLO = 16_384 + 5;
const HELLO_TIMEOUT_MS = 15_000;
const HOST = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

/** Everything that is not the public internet: a listed name must not lead into the machine's own networks. */
const PRIVATE = new BlockList();
const PRIVATE_NETS: [string, number][] = [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]];
for (const [net, bits] of PRIVATE_NETS) PRIVATE.addSubnet(net, bits, "ipv4");

export function isPublicAddress(address: string): boolean {
  return isIP(address) === 4 && !PRIVATE.check(address, "ipv4");
}

/** The listed host a CONNECT asks for; null for everything else. */
export function allowedHost(target: string, hosts: ReadonlySet<string>): string | null {
  const host = /^([^:]+):443$/.exec(target.toLowerCase())?.[1] ?? "";
  return HOST.test(host) && isIP(host) === 0 && hosts.has(host) ? host : null;
}

/**
 * The server name in a TLS ClientHello. `more`: not all of it is here yet. Null when it is no ClientHello in one
 * record, names no server, or hides the real name (encrypted client hello).
 */
export function clientHelloName(data: Buffer): string | null | "more" {
  if (data.length && data[0] !== 0x16) return null;
  if (data.length < 5) return "more";
  const record = data.readUInt16BE(3);
  if (record < 4 || record > 16_384) return null;
  if (data.length < 5 + record) return "more";
  const hello = data.subarray(5, 5 + record);
  if (hello[0] !== 0x01 || hello.readUIntBE(1, 3) > hello.length - 4) return null;
  try {
    let at = 4 + 2 + 32;
    at += 1 + hello.readUInt8(at);
    at += 2 + hello.readUInt16BE(at);
    at += 1 + hello.readUInt8(at);
    const end = at + 2 + hello.readUInt16BE(at);
    if (end > hello.length) return null;
    at += 2;
    let name: string | null = null;
    while (at < end) {
      const type = hello.readUInt16BE(at);
      const size = hello.readUInt16BE(at + 2);
      const body = hello.subarray(at + 4, at + 4 + size);
      if (body.length !== size || type === 0xfe0d) return null;
      if (type === 0x0000) {
        // Exactly one host name: a list or a second extension would leave it open which one counts.
        if (name !== null || body.readUInt16BE(0) !== size - 2 || body.readUInt8(2) !== 0 || body.readUInt16BE(3) !== size - 5) return null;
        name = body.subarray(5).toString("latin1").toLowerCase();
      }
      at += 4 + size;
    }
    return name;
  } catch {
    return null;
  }
}

/** The paths of a model call, and nothing else a model server offers. */
export const MODEL_CALL = /^\/v1\/messages(\/count_tokens)?(\?[A-Za-z0-9=&_.,%-]{0,200})?$/;
/** The machine as a container on Docker's open network names it; egress.ts adds the name where Docker does not. */
const MACHINE = "host.docker.internal";

/** A client may ask in a proxy's way, with the whole address; only the path counts, the target is fixed. */
function modelPath(url: string): string | null {
  const path = url.replace(/^http:\/\/[^/]+/i, "");
  return MODEL_CALL.test(path) ? path : null;
}

export interface ProxyOptions {
  hosts: Iterable<string>;
  /** The port of the model server on the machine itself; absent for every run whose model is elsewhere. */
  local?: { port: number; host?: string };
  /** Called per refused connection; the target is a stranger's, cut to plain characters. */
  refused?: (target: string) => void;
  resolve?: (host: string) => Promise<string[]>;
  dial?: (address: string) => Socket;
}

const resolvePublic = async (host: string): Promise<string[]> => (await lookup(host, { all: true, family: 4 })).map((entry) => entry.address);

export function createProxy(options: ProxyOptions): Server {
  const hosts = new Set(options.hosts);
  const resolve = options.resolve ?? resolvePublic;
  const dial = options.dial ?? ((address: string) => connect(443, address));
  const refused = (target: string) => options.refused?.(target.replace(/[^A-Za-z0-9.:_-]/g, "?").slice(0, 120));
  let tunnels = 0;

  const pass = (request: IncomingMessage, response: ServerResponse, path: string, local: NonNullable<ProxyOptions["local"]>) => {
    // The server sees a caller from its own machine; nothing about the proxy or the container is passed on.
    const headers = Object.fromEntries(Object.entries(request.headers).filter(([name]) => !["connection", "proxy-connection", "proxy-authorization", "host"].includes(name)));
    const upstream = httpRequest({ host: local.host ?? MACHINE, port: local.port, method: "POST", path, headers: { ...headers, host: `localhost:${local.port}` } }, (answer) => {
      response.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(response);
    });
    upstream.on("error", () => {
      refused(`local:${local.port}`);
      if (!response.headersSent) response.writeHead(502, { connection: "close" });
      response.end();
    });
    response.on("close", () => upstream.destroy());
    request.pipe(upstream);
  };

  const server = createServer((request, response) => {
    const path = options.local && request.method === "POST" ? modelPath(request.url ?? "") : null;
    if (options.local && path) return pass(request, response, path, options.local);
    refused(`http:${request.headers.host ?? ""}`);
    response.writeHead(403, { connection: "close" }).end("only CONNECT to listed hosts\n");
  });
  server.on("upgrade", (_request, socket) => socket.destroy());
  server.on("clientError", (_error, socket) => socket.destroy());

  server.on("connect", (request, client: Socket, head: Buffer) => {
    client.on("error", () => client.destroy());
    const target = request.url ?? "";
    const host = allowedHost(target, hosts);
    if (!host || tunnels >= MAX_TUNNELS) {
      refused(target);
      client.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return;
    }
    tunnels += 1;
    client.once("close", () => { tunnels -= 1; });
    client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    client.setTimeout(HELLO_TIMEOUT_MS, () => client.destroy());

    let hello = Buffer.alloc(0);
    const read = (chunk: Buffer) => {
      hello = Buffer.concat([hello, chunk]);
      const name = clientHelloName(hello);
      if (name === "more" && hello.length < MAX_HELLO) return;
      client.off("data", read);
      client.pause();
      if (name !== host) {
        refused(`${host}:sni`);
        client.destroy();
        return;
      }
      void open(host);
    };
    const open = async (name: string) => {
      const addresses = await resolve(name).catch(() => [] as string[]);
      const address = addresses[0];
      if (client.destroyed) return;
      // A name that leads to any private address is treated as tampered with.
      if (!address || !addresses.every(isPublicAddress)) {
        refused(`${name}:dns`);
        client.destroy();
        return;
      }
      const upstream = dial(address);
      upstream.on("error", () => client.destroy());
      upstream.once("close", () => client.destroy());
      client.once("close", () => upstream.destroy());
      upstream.once("connect", () => {
        client.setTimeout(0);
        client.setKeepAlive(true, 30_000);
        upstream.setKeepAlive(true, 30_000);
        upstream.write(hello);
        client.pipe(upstream);
        upstream.pipe(client);
      });
    };
    client.on("data", read);
    if (head.length) read(head);
  });
  return server;
}

/** Inside the container: the end of stdin means the node is gone, and then nothing goes out any more. */
export function serve(hosts: string[], port: number, local?: number): void {
  const server = createProxy({ hosts, refused: (target) => console.log(`refused ${target}`), ...(local ? { local: { port: local } } : {}) });
  // A model on this machine thinks for minutes before its answer begins.
  server.requestTimeout = 0;
  server.listen(port, "0.0.0.0", () => console.log("ready"));
  process.stdin.resume();
  for (const event of ["end", "close", "error"]) process.stdin.on(event, () => process.exit(0));
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => process.exit(0));
}
