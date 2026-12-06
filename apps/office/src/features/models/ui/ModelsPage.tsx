import Link from "next/link";
import { Button } from "@ugur/ui";
import { Block, listBox, Nothing, Notice, Page, textLink } from "@/src/ui/parts";
import type { ModelSettings } from "../types";
import { CoderModels } from "./CoderModels";
import { CustomProviderForm } from "./CustomProviderForm";
import { ModelHealthTable, RoutePreview } from "./ModelHealth";
import { ProviderRow } from "./ProviderRow";
import { RoleDefaults } from "./RoleDefaults";
import { RoutingSettings } from "./RoutingSettings";

/** /settings/models: which models the agents may use, with which keys, and what each role tries first. */
export function ModelsPage({ settings }: { settings: ModelSettings }) {
  const { catalog, credentials, use, health, canManage, error } = settings;
  const routing = health?.routing ?? catalog?.routing;
  const automatic = routing && routing.mode !== "manual";
  const keys = new Map(credentials.map((credential) => [credential.providerId, credential]));
  const active = catalog?.providers.filter((provider) => provider.available) ?? [];
  const inactive = catalog?.providers.filter((provider) => !provider.available) ?? [];
  const editable = canManage && Boolean(catalog?.keyStore);
  const row = (provider: (typeof active)[number]) => <ProviderRow key={provider.id} provider={provider} credential={keys.get(provider.id)} use={use[provider.id]} editable={editable} />;

  return (
    <Page
      title="Modelle"
      intro="Mit einem Schlüssel stehen die Modelle eines Anbieters im Chat und für die Rollen zur Wahl. Schlüssel liegen verschlüsselt in der Agenten-API und werden nie wieder angezeigt, nur ihre letzten vier Zeichen."
      actions={
        <Button asChild variant="outline" size="sm">
          <Link href="/settings/usage">Verbrauch</Link>
        </Button>
      }
    >
      {error ? <Notice tone="error">{error}</Notice> : null}
      {canManage ? null : <Notice>Ändern darf nur der Owner.</Notice>}
      {catalog && !catalog.keyStore ? <Notice tone="error">Die Schlüsselablage ist noch nicht eingerichtet: Der Agenten-API fehlt PROVIDER_KEYS_SECRET (pnpm ugur api secrets --apply).</Notice> : null}

      {catalog ? (
        <>
          {routing ? (
            <Block title="Modellauswahl" hint="Wie die Plattform für jeden Schritt ein Modell wählt. Ein im Gespräch gewähltes Modell geht immer vor; in privaten Projekten antworten nur Anbieter ohne Datenauswertung.">
              <RoutingSettings routing={routing} canManage={canManage} />
            </Block>
          ) : null}
          {health?.preview.length ? (
            <Block title={automatic ? "So wählt die Plattform gerade" : "Reihenfolge je Rolle"} hint="Die ersten Modelle, die jede Rolle jetzt versuchen würde. Ändert sich mit jedem Aufruf, den die Plattform sieht.">
              <RoutePreview preview={health.preview} catalog={catalog} />
            </Block>
          ) : null}
          <Block
            title="Standardmodell je Rolle (Cloud, über API-Schlüssel)"
            hint={automatic ? "Gilt nur im Modus „Fest“. In Auto und Auto-Free wählt die Plattform selbst; ein Modell je Mitarbeiter oder Gespräch geht weiter vor." : "Fällt das gewählte Modell aus, geht es in der eingebauten Reihenfolge weiter."}
          >
            <RoleDefaults catalog={catalog} canManage={canManage} />
          </Block>
          {catalog.coders?.length ? (
            <Block
              title="Coding-CLIs auf deinen Rechnern"
              hint={
                <>
                  Ein Rechner programmiert mit dem CLI, das dort angemeldet ist: über dein Abo, oder mit einem API-Schlüssel, der nur auf diesem Rechner liegt. Die Plattform stuft jedes Ticket in eine Klasse ein; hier steht, welches Modell die Klasse bekommt. Welches Konto ein Rechner nutzt, steht unter{" "}
                  <Link href="/settings/machines" className={textLink}>
                    Rechner
                  </Link>
                  .
                </>
              }
            >
              <CoderModels coders={catalog.coders} canManage={canManage} />
            </Block>
          ) : null}
          <Block title={`Aktive Anbieter (${active.length})`} hint="Aufklappen zeigt Modelle mit Preis und Verbrauch der letzten 30 Tage, Guthaben und Schlüssel.">
            {active.length ? <ul className={listBox}>{active.map(row)}</ul> : <Nothing>Noch kein Anbieter hat einen Schlüssel.</Nothing>}
          </Block>
          {inactive.length ? (
            <Block title={`Weitere Anbieter (${inactive.length})`} hint="Aufklappen und einen Schlüssel eintragen.">
              <ul className={listBox}>{inactive.map(row)}</ul>
            </Block>
          ) : null}
          {health ? (
            <Block title="Gelernt je Modell" hint="Zuverlässigkeit (Bayes-Schätzung, ältere Aufrufe zählen nach drei Tagen halb), Qualität aus den Urteilen der QA über die Umsetzungen des Modells (nach 14 Tagen halb), Antwortzeit und Limits. Daraus ordnen Auto und Auto-Free die Modelle.">
              <ModelHealthTable health={health.health} canManage={canManage} />
            </Block>
          ) : null}
          {editable ? (
            <Block title="Eigener Anbieter" hint="Jeder Endpunkt im OpenAI-Format, z. B. ein eigener vLLM-Server oder ein Proxy wie LiteLLM.">
              <CustomProviderForm />
            </Block>
          ) : null}
        </>
      ) : null}
    </Page>
  );
}
