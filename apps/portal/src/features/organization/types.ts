export interface OrganizationCatalog {
  departments: { id: string; name: string; purpose: string; sortOrder: number }[];
  roles: {
    id: string;
    departmentId: string;
    name: string;
    purpose: string;
    responsibilities: string[];
    capabilities: string[];
    version: number;
  }[];
  definitions: { id: string; roleId: string; runtimeKey: string; version: number }[];
  instances: {
    id: string;
    name: string;
    definitionId: string | null;
    roleId: string | null;
    departmentId: string | null;
    active: boolean;
    executable: boolean;
    desk: { x: number | null; y: number | null };
    version?: number;
  }[];
}

export interface OrganizationAuditEntry {
  id: string;
  actor: string;
  scope: string;
  action: string;
  entityId: string;
  before: unknown;
  after: unknown;
  createdAt: number;
}

export interface ExecutionNode {
  id: string;
  name: string;
  projectId: string | null;
  status: "paired" | "online" | "offline" | "revoked";
  capabilities: {
    host?: { platform?: string; architecture?: string; logicalCpus?: number | null; memoryBytes?: number | null };
    containers?: { available: boolean; rootless?: boolean };
    gpus?: string[];
    localModelServices?: { name: string; models: string[] }[];
  };
  lastSeenAt: number | null;
  createdAt: number;
  revokedAt: number | null;
}

export interface NodeControlPlane {
  environment: "dev" | "prod";
  nodes: ExecutionNode[];
}
