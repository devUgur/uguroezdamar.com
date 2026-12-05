/**
 * What a provider says about the account behind a key: what is left to spend and, where it reports it, what was spent.
 * The ledger computes costs from list prices; this is the other side, so both can be compared. Read-only calls that
 * cost nothing. A provider without such an endpoint simply has no reader here.
 */
export interface ProviderAccount {
  /** False: the provider would refuse calls right now. */
  usable: boolean;
  currency: string;
  /** Credit left; null: unlimited or billed afterwards. */
  balance: number | null;
  /** Spent as the provider counts it, where it says so. */
  spent: { today: number | null; month: number | null } | null;
  /** A limit of the key itself. */
  limit: number | null;
}

type Reader = (get: (url: string) => Promise<unknown>) => Promise<ProviderAccount>;

const number = (value: unknown): number | null => {
  const parsed = typeof value === "string" ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : null;
};

const READERS: Record<string, Reader> = {
  async deepseek(get) {
    const answer = (await get("https://api.deepseek.com/user/balance")) as { is_available?: boolean; balance_infos?: { currency?: string; total_balance?: string }[] };
    const infos = answer.balance_infos ?? [];
    const info = infos.find((entry) => entry.currency === "USD") ?? infos[0];
    return { usable: answer.is_available !== false, currency: info?.currency ?? "USD", balance: number(info?.total_balance), spent: null, limit: null };
  },
  async openrouter(get) {
    const { data } = (await get("https://openrouter.ai/api/v1/key")) as { data?: Record<string, unknown> };
    const remaining = number(data?.limit_remaining);
    return {
      usable: remaining === null || remaining > 0,
      currency: "USD",
      balance: remaining,
      spent: { today: number(data?.usage_daily), month: number(data?.usage_monthly) },
      limit: number(data?.limit),
    };
  },
};

export const hasAccountReader = (providerId: string): boolean => providerId in READERS;

const TIMEOUT_MS = 6_000;

/** The provider's answer, or the reason there is none; never throws and never repeats the key. */
export async function readAccount(providerId: string, apiKey: string, fetcher: typeof fetch = fetch): Promise<{ account: ProviderAccount | null; error: string | null }> {
  const reader = READERS[providerId];
  if (!reader) return { account: null, error: null };
  try {
    const account = await reader(async (url) => {
      const response = await fetcher(url, { headers: { authorization: `Bearer ${apiKey}`, accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    });
    return { account, error: null };
  } catch (error) {
    return { account: null, error: (error instanceof Error ? error.message : String(error)).replaceAll(apiKey, "…").slice(0, 200) };
  }
}
