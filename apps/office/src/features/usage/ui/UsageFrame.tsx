import { Suspense, type ReactNode } from "react";
import { Page } from "@/src/ui/parts";
import { UsageNav } from "./UsageNav";

/** What every view of Verbrauch & Limits has in common. */
export function UsageFrame({ intro, actions, children }: { intro: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <Page title="Verbrauch & Limits" intro={intro} actions={actions}>
      <Suspense>
        <UsageNav />
      </Suspense>
      {children}
    </Page>
  );
}
