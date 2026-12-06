import type { InfraReading, InfraUsagePort } from "../platform/ports.ts";

/**
 * Cloudflare's own usage of this account since a day, from the GraphQL Analytics API (Account Analytics: Read). Two
 * queries, one for sums per day and one for stored amounts and today's breakdown; answers are kept five minutes per
 * isolate, so opening the settings often costs at most two queries each five minutes. The CLI uses the same adapter
 * (`pnpm ugur cf usage`), so this file stays free of anything but erasable TypeScript.
 */
const SUMS = `query Sums($account: string!, $from: Date!, $fromTime: Time!) {
  viewer { accounts(filter: { accountTag: $account }) {
    workers: workersInvocationsAdaptive(limit: 2000, filter: { datetime_geq: $fromTime }) { sum { requests cpuTimeUs } dimensions { date scriptName } }
    objects: durableObjectsInvocationsAdaptiveGroups(limit: 100, filter: { date_geq: $from }) { sum { requests } dimensions { date } }
    periodic: durableObjectsPeriodicGroups(limit: 100, filter: { date_geq: $from }) { sum { duration rowsRead rowsWritten } dimensions { date } }
    d1: d1AnalyticsAdaptiveGroups(limit: 500, filter: { date_geq: $from }) { sum { rowsRead rowsWritten } dimensions { date databaseId } }
    kv: kvOperationsAdaptiveGroups(limit: 500, filter: { date_geq: $from }) { sum { requests } dimensions { date actionType } }
    ai: aiInferenceAdaptiveGroups(limit: 1000, filter: { date_geq: $from }) { sum { totalNeurons } dimensions { date modelId } }
    r2: r2OperationsAdaptiveGroups(limit: 2000, filter: { date_geq: $from }) { sum { requests } dimensions { date actionType } }
    vectorize: vectorizeV2QueriesAdaptiveGroups(limit: 100, filter: { date_geq: $from }) { sum { queriedVectorDimensions } dimensions { date } }
  } }
}`;

const STORED = `query Stored($account: string!, $recent: Date!) {
  viewer { accounts(filter: { accountTag: $account }) {
    d1Storage: d1StorageAdaptiveGroups(limit: 100, filter: { date_geq: $recent }, orderBy: [date_DESC]) { max { databaseSizeBytes } dimensions { date databaseId } }
    objectStorage: durableObjectsSqlStorageGroups(limit: 10, filter: { date_geq: $recent }, orderBy: [date_DESC]) { max { storedBytes } dimensions { date } }
    r2Storage: r2StorageAdaptiveGroups(limit: 100, filter: { date_geq: $recent }, orderBy: [date_DESC]) { max { payloadSize metadataSize } dimensions { date bucketName } }
    queries: d1QueriesAdaptiveGroups(limit: 12, filter: { date_geq: $recent }, orderBy: [sum_rowsRead_DESC]) { count sum { rowsRead rowsWritten } dimensions { query } }
  } }
}`;

type Row = { count?: number; sum?: Record<string, number>; max?: Record<string, number>; dimensions?: Record<string, string> };
type Answer = Record<string, Row[] | undefined>;

/** R2 bills what changes or lists a bucket as class A and what reads an object as class B; deleting is free. */
const R2_CLASS_B = new Set(["HeadBucket", "HeadObject", "GetObject", "UsageSummary", "GetBucketEncryption", "GetBucketLocation", "GetBucketCors", "GetBucketLifecycleConfiguration"]);
const R2_FREE = new Set(["DeleteObject", "DeleteObjects", "DeleteBucket", "AbortMultipartUpload"]);
const KV_KEYS: Record<string, string> = { read: "kv.reads", write: "kv.writes", delete: "kv.deletes", list: "kv.lists" };

const KEEP_MS = 5 * 60_000;
const DAY_MS = 86_400_000;

/** Everything that happened on one day, or by one script, database or model on the last day. */
class Sums {
  readonly days = new Map<string, Record<string, number>>();
  readonly parts = new Map<string, Map<string, number>>();

  add(key: string, row: Row, amount: number | undefined, today: string, part?: string): void {
    const day = row.dimensions?.date;
    if (!day || !amount) return;
    const values = this.days.get(day) ?? {};
    values[key] = (values[key] ?? 0) + amount;
    this.days.set(day, values);
    if (!part || day !== today) return;
    const parts = this.parts.get(key) ?? new Map<string, number>();
    parts.set(part, (parts.get(part) ?? 0) + amount);
    this.parts.set(key, parts);
  }
}

/** The newest value of each name; the rows come newest first. */
function newest(rows: Row[] | undefined, name: string, value: (row: Row) => number): number {
  const seen = new Map<string, number>();
  for (const row of rows ?? []) {
    const id = row.dimensions?.[name] ?? "";
    if (!seen.has(id)) seen.set(id, value(row));
  }
  return [...seen.values()].reduce((sum, amount) => sum + amount, 0);
}

export function cloudflareUsage(token: string, accountId: string, fetcher: typeof fetch = fetch): InfraUsagePort {
  let kept: { at: number; from: string; value: Promise<InfraReading> } | undefined;

  async function ask(query: string, variables: Record<string, string>): Promise<Answer> {
    const response = await fetcher("https://api.cloudflare.com/client/v4/graphql", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ query, variables: { account: accountId, ...variables } }),
    });
    if (!response.ok) throw new Error(`Cloudflare analytics answered ${response.status}`);
    const answer = (await response.json()) as { data?: { viewer?: { accounts?: Answer[] } } | null; errors?: { message: string }[] | null };
    if (answer.errors?.length) throw new Error(`Cloudflare analytics: ${answer.errors.map((error) => error.message).join("; ").slice(0, 300)}`);
    return answer.data?.viewer?.accounts?.[0] ?? {};
  }

  async function read(from: string, databases: Record<string, string>): Promise<InfraReading> {
    const now = Date.now();
    const today = new Date(now).toISOString().slice(0, 10);
    const recent = new Date(now - DAY_MS).toISOString().slice(0, 10);
    const [sums, stored] = await Promise.all([ask(SUMS, { from, fromTime: `${from}T00:00:00Z` }), ask(STORED, { recent })]);
    const total = new Sums();
    const add = (key: string, row: Row, amount: number | undefined, part?: string) => total.add(key, row, amount, today, part);
    for (const row of sums.workers ?? []) {
      const script = row.dimensions?.scriptName;
      add("workers.requests", row, row.sum?.requests, script);
      add("workers.cpuMs", row, (row.sum?.cpuTimeUs ?? 0) / 1_000, script);
    }
    for (const row of sums.objects ?? []) add("do.requests", row, row.sum?.requests);
    for (const row of sums.periodic ?? []) {
      add("do.duration", row, row.sum?.duration);
      add("do.rowsRead", row, row.sum?.rowsRead);
      add("do.rowsWritten", row, row.sum?.rowsWritten);
    }
    for (const row of sums.d1 ?? []) {
      const id = row.dimensions?.databaseId ?? "";
      add("d1.rowsRead", row, row.sum?.rowsRead, databases[id] ?? id.slice(0, 8));
      add("d1.rowsWritten", row, row.sum?.rowsWritten, databases[id] ?? id.slice(0, 8));
    }
    for (const row of sums.kv ?? []) {
      const key = KV_KEYS[row.dimensions?.actionType ?? ""];
      if (key) add(key, row, row.sum?.requests);
    }
    for (const row of sums.ai ?? []) add("ai.neurons", row, row.sum?.totalNeurons, row.dimensions?.modelId);
    for (const row of sums.r2 ?? []) {
      const action = row.dimensions?.actionType ?? "";
      if (!R2_FREE.has(action)) add(R2_CLASS_B.has(action) ? "r2.classB" : "r2.classA", row, row.sum?.requests, action);
    }
    for (const row of sums.vectorize ?? []) add("vectorize.queried", row, row.sum?.queriedVectorDimensions);
    return {
      days: [...total.days].map(([day, values]) => ({ day, values })).sort((left, right) => left.day.localeCompare(right.day)),
      stored: {
        "d1.storage": newest(stored.d1Storage, "databaseId", (row) => row.max?.databaseSizeBytes ?? 0),
        "do.storage": newest(stored.objectStorage, "", (row) => row.max?.storedBytes ?? 0),
        "r2.storage": newest(stored.r2Storage, "bucketName", (row) => (row.max?.payloadSize ?? 0) + (row.max?.metadataSize ?? 0)),
      },
      parts: Object.fromEntries([...total.parts].map(([key, parts]) => [key, [...parts].map(([label, used]) => ({ label, used }))])),
      queries: (stored.queries ?? []).map((row) => ({
        sql: (row.dimensions?.query ?? "").replace(/\s+/g, " ").trim().slice(0, 600),
        count: row.count ?? 0,
        rowsRead: row.sum?.rowsRead ?? 0,
        rowsWritten: row.sum?.rowsWritten ?? 0,
      })),
    };
  }

  return {
    read(from, databases) {
      const now = Date.now();
      if (!kept || kept.from !== from || now - kept.at > KEEP_MS) {
        const value = read(from, databases);
        kept = { at: now, from, value };
        // A failed answer is not kept: the next call asks again.
        value.catch(() => {
          if (kept?.value === value) kept = undefined;
        });
      }
      return kept.value;
    },
  };
}
