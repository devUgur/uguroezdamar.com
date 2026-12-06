/** Tool servers as the agents API serves them (apps/api/src/mcp/servers.ts). A token never leaves the API. */
export interface ServerTool {
  name: string;
  description: string;
  readOnly: boolean;
}

export interface ToolServer {
  id: string;
  name: string;
  label: string;
  url: string;
  hasToken: boolean;
  agents: string[];
  mode: "ask" | "read";
  strictOk: boolean;
  enabled: boolean;
  tools: ServerTool[];
  toolsAt: number | null;
  lastError: string | null;
  createdAt: number;
}

export interface ToolServers {
  servers: ToolServer[];
  limits: { servers: number; toolsPerRun: number };
  /** False: the key store is not set up, so a token cannot be stored. */
  keyStore: boolean;
}
