import api from "../index.ts";
import { clockWork } from "../maintenance.ts";
import { platformFrom, type CloudflareBindings } from "./platform.ts";

/**
 * The Worker entry (wrangler.jsonc "main"). It turns Cloudflare's bindings into the platform ports and hands the
 * request to the core; the Durable Object classes are exported here because wrangler finds them in the entry.
 */
export { AgentRuntime } from "./agent-object.ts";
export { LiveHub } from "./hub-object.ts";
export { KnowledgeIndexer } from "./indexer-object.ts";
export { OfficePresence } from "./presence-object.ts";
export { Workstation } from "./workstation-object.ts";
export { NodeSession } from "./node-session-object.ts";
export { GitGateway, PreviewGateway, RegistryGateway } from "./gateways.ts";

export default {
  fetch(request: Request, bindings: CloudflareBindings, ctx: ExecutionContext): Promise<Response> {
    return api.fetch(request, platformFrom(bindings), ctx);
  },
  /** Cron (wrangler.jsonc "triggers"): the maintenance every quarter hour, the autopilot alone in between. */
  scheduled(controller: ScheduledController, bindings: CloudflareBindings, ctx: ExecutionContext): void {
    ctx.waitUntil(clockWork(platformFrom(bindings), controller.scheduledTime).catch((error: unknown) => console.error("maintenance failed", error instanceof Error ? error.message : error)));
  },
} satisfies ExportedHandler<CloudflareBindings>;
