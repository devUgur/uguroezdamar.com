import { Block, listBox } from "@/src/ui/parts";
import { QuotaRow } from "./QuotaRow";
import type { QuotaState } from "./types";

interface QuotaListProps {
  quotas: QuotaState[];
  days: string[];
  /** Only these services; left out: all of them. */
  services?: readonly string[];
}

/** The host's limits, one box per service. */
export function QuotaList({ quotas, days, services }: QuotaListProps) {
  const shown = services ?? [...new Set(quotas.map((quota) => quota.service))];
  return (
    <div className="grid items-start gap-6 @4xl:grid-cols-2">
      {shown.map((service) => (
        <Block key={service} title={service}>
          <ul className={listBox}>
            {quotas
              .filter((quota) => quota.service === service)
              .map((quota) => (
                <li key={quota.key}>
                  <QuotaRow quota={quota} days={days} />
                </li>
              ))}
          </ul>
        </Block>
      ))}
    </div>
  );
}
