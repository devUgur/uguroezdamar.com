/** GET /api/data (apps/api/src/data/routes.ts). */
export interface DataOverview {
  environment: string;
  storage: { database: string; region: string; config: string; files: string };
  lastEventAt: number | null;
  groups: { name: string; tables: { name: string; label: string; rows: number }[] }[];
}

export type DataCell = string | number | null | { protected: true };

/** GET /api/data/tables/:name. */
export interface DataTable {
  table: { name: string; label: string; group: string };
  columns: { name: string; protected: boolean }[];
  rows: DataCell[][];
  offset: number;
  pageSize: number;
  more: boolean;
}

/** GET /api/usage/infra: today's usage of the host against the limits of its plan. */
export interface InfraUsage {
  available: boolean;
  reason?: string;
  measures: { key: string; label: string; used: number; limit: number; share: number; warn: boolean }[];
}
