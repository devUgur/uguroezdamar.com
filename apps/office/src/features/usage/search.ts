import type { UsageQuery } from "./types";

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** The filter from the address of a page. */
export async function usageQuery(searchParams: SearchParams): Promise<UsageQuery> {
  const params = await searchParams;
  const first = (key: string): string | undefined => {
    const value = params[key];
    return (Array.isArray(value) ? value[0] : value) || undefined;
  };
  return { from: first("from"), to: first("to"), project: first("project"), agent: first("agent"), provider: first("provider"), model: first("model") };
}
