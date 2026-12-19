import { accessHint, secretValues } from "./infisical.ts";
import type { Stage } from "./stages.ts";

/** Where and how the CLI reaches the agent API: the portal's service token, never printed. */
export interface AgentApiTarget {
  url: string;
  token: string;
}

/** The stage's API from Infisical; null with a message when that is not possible. */
export function agentApiTarget(stage: Stage): AgentApiTarget | null {
  const secrets = secretValues(stage, ["API_URL", "API_SERVICE_TOKEN"]);
  if (!secrets?.API_URL || !secrets.API_SERVICE_TOKEN) {
    console.error(secrets ? `API_URL oder API_SERVICE_TOKEN fehlt in Infisical (${stage}).` : accessHint());
    return null;
  }
  return { url: secrets.API_URL.replace(/\/+$/, ""), token: secrets.API_SERVICE_TOKEN };
}

export interface AgentApiCall {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  /** Sent as JSON. */
  body?: unknown;
  /** github:write and the like: the portal passes the owner's scopes the same way. */
  scopes?: string[];
}

/** One call; the answer's status and JSON body (an empty object when it is none). */
export async function callAgentApi<T>(target: AgentApiTarget, path: string, call: AgentApiCall = {}): Promise<{ status: number; body: T }> {
  const response = await fetch(`${target.url}${path}`, {
    method: call.method ?? "GET",
    ...(call.body === undefined ? {} : { body: JSON.stringify(call.body) }),
    signal: AbortSignal.timeout(60_000),
    headers: {
      authorization: `Bearer ${target.token}`,
      "x-portal-actor": "cli",
      ...(call.body === undefined ? {} : { "content-type": "application/json" }),
      ...(call.scopes?.length ? { "x-portal-scopes": call.scopes.join(",") } : {}),
    },
  });
  return { status: response.status, body: (await response.json().catch(() => ({}))) as T };
}

/** GET on the agent API of a stage; null with a message when that is not possible. */
export async function agentApi<T>(stage: Stage, path: string, call?: AgentApiCall): Promise<{ status: number; body: T } | null> {
  const target = agentApiTarget(stage);
  return target ? callAgentApi<T>(target, path, call) : null;
}
