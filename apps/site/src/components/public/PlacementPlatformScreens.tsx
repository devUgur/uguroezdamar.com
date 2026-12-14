import type { ReactNode } from "react";

interface PlacementPlatformScreensProps {
  locale?: "en" | "de";
}

type StepState = "done" | "current" | "open";

const STEP_MARK: Record<StepState, string> = { done: "●", current: "◐", open: "○" };
const STEP_TEXT: Record<StepState, string> = {
  done: "text-foreground",
  current: "text-foreground",
  open: "text-muted-foreground",
};

/** A schematic window. Its content is an illustration, so it is hidden from assistive technology. */
function Screen({ area, title, children }: { area: string; title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col border border-border bg-background">
      <div className="flex items-center justify-between gap-2 border-b border-border/80 bg-surface px-4 py-2">
        <span className="font-mono text-[10px] font-semibold tracking-wider text-muted-foreground">{area}</span>
        <span className="font-mono text-[11px] text-foreground/80">{title}</span>
      </div>
      <div aria-hidden="true" className="flex flex-1 flex-col gap-3 p-4">
        {children}
      </div>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{label}</span>
      <div className="mt-1 border border-border/80 bg-surface/50 px-3 py-1.5 text-sm text-foreground">{value}</div>
    </div>
  );
}

function Action({ label, primary = false }: { label: string; primary?: boolean }) {
  const tone = primary ? "border-foreground bg-foreground text-background" : "border-border text-foreground";
  return <span className={`border px-3 py-1.5 text-center font-mono text-[11px] ${tone}`}>{label}</span>;
}

export function PlacementPlatformScreens({ locale = "en" }: PlacementPlatformScreensProps) {
  const de = locale === "de";

  const steps: Array<{ label: string; state: StepState }> = [
    { label: de ? "Angebot eingereicht" : "Offer submitted", state: "done" },
    { label: de ? "Angebot in der Buchhaltung erstellt" : "Quotation created in accounting", state: "done" },
    { label: de ? "Unterschrift der Marke" : "Signature by the brand", state: "current" },
    { label: de ? "Freigabe durch den Betreiber" : "Approval by the operator", state: "open" },
    { label: de ? "Kampagne und Rechnung" : "Campaign and invoice", state: "open" },
  ];

  const queue = [
    { id: "A-0001", status: de ? "unterschrieben" : "signed" },
    { id: "A-0002", status: de ? "wartet auf Unterschrift" : "awaiting signature" },
  ];

  return (
    <figure
      role="figure"
      aria-label={
        de
          ? "Nachgestellte Darstellung von drei Bildschirmen: Angebotsantrag, Angebotsstatus und Freigabe"
          : "Recreated illustration of three screens: offer request, offer status and approval"
      }
      className="my-8 rounded-none border border-border bg-surface/50 p-6 sm:p-8"
    >
      <div className="mb-6 border-b border-border/80 pb-4">
        <span className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
          {de ? "Nachgestellte Darstellung" : "Recreated illustration"}
        </span>
        <h3 className="font-serif text-xl font-medium text-foreground sm:text-2xl">
          {de ? "Der Angebotsablauf in drei Bildschirmen" : "The offer workflow in three screens"}
        </h3>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Screen area={de ? "MARKE" : "BRAND"} title={de ? "Angebot anfragen" : "Request an offer"}>
          <Field label={de ? "Produkt" : "Product"} value={de ? "Beispielprodukt" : "Sample product"} />
          <Field label={de ? "Menge" : "Quantity"} value={de ? "500 Stück" : "500 units"} />
          <Field label={de ? "Kampagnenzeitraum" : "Campaign period"} value="01.06. – 31.08." />
          <Field label={de ? "Zielregionen" : "Target regions"} value={de ? "Nordsee, Ostsee" : "North Sea, Baltic Sea"} />
          <Action label={de ? "Angebot anfragen" : "Request quotation"} primary />
        </Screen>

        <Screen area={de ? "MARKE" : "BRAND"} title={de ? "Status des Angebots" : "Offer status"}>
          <ol className="space-y-2">
            {steps.map((step) => (
              <li key={step.label} className={`flex items-start gap-2 text-sm ${STEP_TEXT[step.state]}`}>
                <span className="font-mono">{STEP_MARK[step.state]}</span>
                <span>{step.label}</span>
              </li>
            ))}
          </ol>
          <p className="border-t border-border/60 pt-3 font-mono text-[11px] text-muted-foreground">
            {de
              ? "Der Status aktualisiert sich nach der Unterschrift von selbst."
              : "The status updates by itself after the signature."}
          </p>
          <Action label={de ? "Jetzt unterschreiben" : "Sign now"} primary />
        </Screen>

        <div className="md:col-span-2">
          <Screen area={de ? "BETREIBER" : "OPERATOR"} title={de ? "Angebote prüfen" : "Review offers"}>
            {queue.map((offer) => (
              <div
                key={offer.id}
                className="flex flex-wrap items-center justify-between gap-3 border border-border/80 bg-surface/50 px-3 py-2"
              >
                <span className="font-mono text-xs text-foreground">{offer.id}</span>
                <span className="font-mono text-[11px] text-muted-foreground">{offer.status}</span>
                <span className="flex gap-2">
                  <Action label={de ? "Freigeben" : "Approve"} primary />
                  <Action label={de ? "Ablehnen" : "Reject"} />
                </span>
              </div>
            ))}
          </Screen>
        </div>
      </div>

      <figcaption className="mt-6 border-t border-border/60 pt-4 font-mono text-[11px] leading-5 text-muted-foreground">
        {de
          ? "Schematische, neu gezeichnete Darstellung mit Beispieldaten. Keine Bildschirmfotos und keine Originalgestaltung des Produkts."
          : "Schematic, newly drawn illustration with sample data. Not screenshots and not the product's original design."}
      </figcaption>
    </figure>
  );
}

export default PlacementPlatformScreens;
