/**
 * Model servers on the machine itself (ADR 0052, addendum 2): Ollama and LM Studio. The node asks them on fixed
 * loopback addresses which models they have; a coding CLI in its container reaches the same server under Docker's
 * name for the host. Nothing here is configurable from a job: a job can never point a CLI at another address.
 */
export interface LocalService {
  /** As the heartbeat names it; the platform knows exactly these two. */
  name: "Ollama" | "LM Studio";
  port: number;
  /** Where the node reads the list of models. */
  list: string;
  models(body: Record<string, unknown>): string[];
}

const names = (items: unknown, field: string): string[] =>
  Array.isArray(items)
    ? items.map((item) => {
        const value = item && typeof item === "object" ? (item as Record<string, unknown>)[field] : null;
        return typeof value === "string" ? value.slice(0, 160) : "";
      })
    : [];

export const OLLAMA: LocalService = { name: "Ollama", port: 11434, list: "http://127.0.0.1:11434/api/tags", models: (body) => names(body.models, "name") };
export const LM_STUDIO: LocalService = { name: "LM Studio", port: 1234, list: "http://127.0.0.1:1234/v1/models", models: (body) => names(body.data, "id") };
export const LOCAL_SERVICES: readonly LocalService[] = [OLLAMA, LM_STUDIO];

/** The host as a container names it. Docker Desktop knows the name itself; the Linux engine gets it from --add-host. */
export const CONTAINER_HOST = "host.docker.internal";
export const HOST_ALIAS = ["--add-host", `${CONTAINER_HOST}:host-gateway`];

/** The server's address inside a coder container. */
export const containerUrl = (service: LocalService): string => `http://${CONTAINER_HOST}:${service.port}`;

/** A model's name as both servers write it ("qwen3-coder:30b", "openai/gpt-oss-20b"); null for anything else. */
export function modelName(text: string): string | null {
  const name = text.trim();
  return /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,119}$/.test(name) ? name : null;
}

const MAX_BYTES = 256_000;

/** The models a server on this machine offers; null when it does not answer. Bounded in time and size. */
export async function localModels(service: LocalService, timeoutMs = 800): Promise<string[] | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(service.list, { signal: controller.signal, redirect: "error", headers: { accept: "application/json" } });
    if (!response.ok || Number(response.headers.get("content-length") ?? 0) > MAX_BYTES) return null;
    const reader = response.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!body || typeof body !== "object" || Array.isArray(body)) return null;
    return service.models(body as Record<string, unknown>).filter(Boolean).slice(0, 100);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
