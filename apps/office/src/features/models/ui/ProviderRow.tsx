import { ChevronRightIcon } from "lucide-react";
import { Badge, Input } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Dot, textLink } from "@/src/ui/parts";
import { deleteProviderKey, saveProviderKey, verifyProviderKey } from "../actions";
import type { Credential, Provider, ProviderModel } from "../types";

interface ProviderRowProps {
  provider: Provider;
  credential: Credential | undefined;
  /** The owner, with a key store that is set up. */
  editable: boolean;
}

const KEY: Record<Provider["keySource"], string> = {
  builtin: "Kein Schlüssel nötig",
  environment: "Schlüssel als Secret der API gesetzt",
  tenant: "Eigener Schlüssel",
  none: "Kein Schlüssel",
};

const price = ({ inputUsdPerM, outputUsdPerM }: ProviderModel) =>
  inputUsdPerM === null || outputUsdPerM === null ? "Preis unbekannt" : inputUsdPerM + outputUsdPerM === 0 ? "kostenlos" : `${inputUsdPerM} / ${outputUsdPerM} $ je Mio. Tokens`;

function Test({ credential }: { credential: Credential }) {
  if (credential.lastError) return <p className="text-xs text-destructive">Letzter Test fehlgeschlagen: {credential.lastError}</p>;
  return (
    <p className="text-xs text-muted-foreground">
      {credential.verifiedAt ? `Geprüft am ${new Date(credential.verifiedAt * 1000).toLocaleString("de-DE", { timeZone: "Europe/Berlin" })} · ${credential.models?.length ?? 0} Modelle` : "Noch nicht geprüft."}
    </p>
  );
}

/** One provider: folded a line, unfolded its key and its models. */
export function ProviderRow({ provider, credential, editable }: ProviderRowProps) {
  const { id, label, models } = provider;
  const keyed = provider.keySource !== "builtin";
  const problem = Boolean(credential?.lastError);
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <Dot tone={problem ? "bad" : provider.available ? "good" : "quiet"} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{label}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {credential ? `${KEY.tenant} …${credential.keyHint}` : KEY[provider.keySource]} · {models.length} Modelle
            </span>
          </span>
          {provider.trainsOnData ? <Badge variant="outline">wertet Daten aus</Badge> : null}
          <span className="hidden text-xs text-muted-foreground @xl:inline">{provider.paid ? "kostenpflichtig" : "kostenlos"}</span>
          <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
        </summary>
        <div className="flex flex-col gap-4 border-t border-border/60 bg-background/30 p-4">
          <p className="text-xs text-muted-foreground">
            {provider.description ? `${provider.description} ` : ""}
            {provider.trainsOnData ? "Darf Eingaben auswerten und ist deshalb für Projekte mit strenger Datenrichtlinie gesperrt." : "Wertet Eingaben nicht aus und ist auch für private Projekte zulässig."}
          </p>
          {credential ? <Test credential={credential} /> : null}
          {keyed && editable ? (
            <div className="flex flex-wrap items-center gap-2">
              <ActionForm action={saveProviderKey} values={{ providerId: id, label }} clear className="flex min-w-60 flex-1 items-center gap-2" aria-label={`Schlüssel für ${label}`}>
                <Input name="apiKey" type="password" autoComplete="off" spellCheck={false} required minLength={8} aria-label={`API-Schlüssel für ${label}`} placeholder={credential ? "Neuen Schlüssel eintragen" : "API-Schlüssel eintragen"} className="h-8" />
                <Submit>{credential ? "Ersetzen" : "Speichern"}</Submit>
              </ActionForm>
              {(credential || provider.keySource === "environment") && provider.canDiscover ? (
                <ActionForm action={verifyProviderKey} values={{ providerId: id }}>
                  <Submit variant="outline">Testen und Modelle laden</Submit>
                </ActionForm>
              ) : null}
              {credential ? (
                <ActionForm action={deleteProviderKey} values={{ providerId: id }}>
                  <Submit variant="ghost" confirm="Wirklich löschen?">
                    Schlüssel löschen
                  </Submit>
                </ActionForm>
              ) : null}
            </div>
          ) : null}
          {provider.keyUrl && keyed ? (
            <a href={provider.keyUrl} target="_blank" rel="noreferrer" className={`self-start text-xs ${textLink}`}>
              Schlüssel beim Anbieter erstellen
            </a>
          ) : null}
          {models.length ? (
            <ul className="grid max-h-72 gap-x-6 overflow-y-auto text-sm [scrollbar-width:thin] @2xl:grid-cols-2">
              {models.map((model) => (
                <li key={model.id} className="flex items-baseline justify-between gap-3 border-b border-border/40 py-1.5">
                  <span className="min-w-0 truncate" title={model.note ?? model.id}>
                    {model.label}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">{price(model)}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </details>
    </li>
  );
}
