/**
 * Limits of the SQL port that the core keeps on every host (ADR 0040, 0045; plan section 14.3, H2). They are D1's
 * (https://developers.cloudflare.com/d1/platform/limits/): code that stays inside them runs on Cloudflare, on the Node
 * host and in the tests alike, and the test adapters of both databases reject what D1 would reject.
 */

/** Bound values in one statement. */
export const SQL_MAX_BINDINGS = 100;

/** Queries in one call of the Worker, background work included; a batch counts as one. */
export const SQL_MAX_QUERIES_PER_CALL = 1_000;

/** A list in parts small enough for one statement; the default leaves room for tenant, project and a few more. */
export function inChunks<T>(list: readonly T[], size = 90): T[][] {
  const parts: T[][] = [];
  for (let start = 0; start < list.length; start += size) parts.push(list.slice(start, start + size));
  return parts;
}

/** `?, ?, ?` for an IN list of this many values. */
export const placeholdersFor = (values: readonly unknown[]) => values.map(() => "?").join(", ");
