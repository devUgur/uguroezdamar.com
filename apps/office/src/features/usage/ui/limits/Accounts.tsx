import { cn } from "@ugur/core";
import { listBox, Nothing } from "@/src/ui/parts";
import { getAccounts } from "../../queries";

const money = (value: number, currency: string) => value.toLocaleString("de-DE", { style: "currency", currency });

/** What the providers themselves say is left; the counterpart of the computed cost. */
export async function Accounts() {
  const accounts = await getAccounts();
  if (!accounts.length) return <Nothing>Kein aktiver Anbieter nennt sein Guthaben. DeepSeek und OpenRouter tun es, sobald ein Schlüssel hinterlegt ist.</Nothing>;
  return (
    <ul className={listBox}>
      {accounts.map(({ providerId, account, error }) => (
        <li key={providerId} className="flex flex-wrap items-baseline justify-between gap-x-3 px-4 py-3 text-sm">
          {providerId}
          <span className={cn("font-mono text-xs tabular-nums", error || account?.usable === false ? "text-destructive" : "text-foreground")}>
            {error ? `nicht lesbar (${error})` : null}
            {account ? (account.balance === null ? "kein Limit am Schlüssel" : `${money(account.balance, account.currency)} übrig`) : null}
            {account?.spent?.month != null ? ` · ${money(account.spent.month, account.currency)} diesen Monat` : null}
            {account && !account.usable ? " · Aufrufe gesperrt" : null}
          </span>
        </li>
      ))}
    </ul>
  );
}
