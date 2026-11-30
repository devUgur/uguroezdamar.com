/** GET /api/organization (apps/api/src/organization/catalog.ts). */
export interface Role {
  id: string;
  departmentId: string;
  name: string;
  purpose: string;
  responsibilities: string[];
  capabilities: string[];
  version: number;
}

export interface Instance {
  id: string;
  name: string;
  roleId: string | null;
  active: boolean;
  executable: boolean;
  desk: { x: number | null; y: number | null };
  version?: number;
}

export interface Organization {
  departments: { id: string; name: string; purpose: string }[];
  roles: Role[];
  instances: Instance[];
}

export interface AuditEntry {
  id: string;
  actor: string;
  scope: string;
  action: string;
  entityId: string;
  before: unknown;
  after: unknown;
  createdAt: number;
}
