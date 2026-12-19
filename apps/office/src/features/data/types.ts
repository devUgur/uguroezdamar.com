/** GET /api/data (apps/api/src/data/routes.ts). */
export interface DataOverview {
  environment: string;
  storage: { database: string; region: string; config: string; files: string };
  lastEventAt: number | null;
  /** `kept`: what of a table goes after how many days (retention.ts); null: everything stays; missing: an older API. */
  groups: { name: string; tables: { name: string; label: string; rows: number; kept?: { days: number; what: string } | null }[] }[];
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

