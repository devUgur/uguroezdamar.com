"use client";

import { ExternalLinkIcon, LogOutIcon, MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { Button, ToggleGroup, ToggleGroupItem, useThemeChoice } from "@ugur/ui";
import { Block, listBox, Page } from "@/src/ui/parts";
import { NAME_TAG_CHOICES } from "../hud/nameTags";
import { NAME_TAGS, speakersOf, TALK_OVER, TEXT_SIZES, withSpeakers, type Speakers, type StagePrefs } from "../hud/stagePrefs";
import { useStagePrefs } from "../hud/useStagePrefs";
import { TalkChoices } from "./TalkChoices";

interface AppearancePageProps {
  email: string;
  owner: boolean;
  portalUrl: string;
}

interface ChoiceProps {
  label: string;
  hint?: string;
  value: string | undefined;
  options: readonly { value: string; label: string; icon?: typeof SunIcon }[];
  onChange: (value: string) => void;
}

function Choice({ label, hint, value, options, onChange }: ChoiceProps) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div className="min-w-0">
        <p className="text-sm font-medium">{label}</p>
        {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      </div>
      <ToggleGroup type="single" variant="outline" size="sm" value={value ?? ""} onValueChange={(next) => next && onChange(next)} aria-label={label}>
        {options.map(({ value: option, label: text, icon: Icon }) => (
          <ToggleGroupItem key={option} value={option} className="gap-1.5 px-2.5">
            {Icon ? <Icon /> : null}
            {text}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </li>
  );
}

const THEMES = [
  { value: "light", label: "Hell", icon: SunIcon },
  { value: "dark", label: "Dunkel", icon: MoonIcon },
  { value: "system", label: "System", icon: MonitorIcon },
];

/** /settings/appearance: what belongs to the person and this browser, not to the work. */
export function AppearancePage({ email, owner, portalUrl }: AppearancePageProps) {
  const { theme, setTheme } = useThemeChoice();
  const [prefs, setPrefs] = useStagePrefs();
  return (
    <Page title="Darstellung" intro="Gilt nur für dich in diesem Browser.">
      <Block title="Darstellung">
        <ul className={listBox}>
          <Choice label="Farben" value={prefs ? (theme ?? "system") : undefined} options={THEMES} onChange={setTheme} />
          <Choice
            label="Textgröße"
            hint="Für das ganze Office, in kleinen Schritten."
            value={prefs?.textSize}
            options={[
              { value: "compact", label: "Kompakt" },
              { value: "normal", label: "Normal" },
              { value: "large", label: "Groß" },
            ]}
            onChange={(textSize) => setPrefs({ textSize: TEXT_SIZES.find((size) => size === textSize) ?? "normal" })}
          />
          <Choice
            label="Büro als"
            hint="Die Karte braucht keine Grafikkarte."
            value={prefs?.mode}
            options={[
              { value: "3d", label: "3D-Welt" },
              { value: "2d", label: "Karte" },
            ]}
            onChange={(mode) => setPrefs({ mode: mode as StagePrefs["mode"] })}
          />
          <Choice
            label="Namensschilder"
            hint="Bei „Auswahl“ trägt nur ein Schild, wen du anklickst oder mit der Maus berührst."
            value={prefs?.names}
            options={NAME_TAG_CHOICES}
            onChange={(names) => setPrefs({ names: NAME_TAGS.find((tags) => tags === names) ?? "selected" })}
          />
          <Choice
            label="Kamera folgt der Auswahl"
            hint="Beim Anklicken fährt die Kamera zur Figur und bleibt bei ihr."
            value={prefs ? (prefs.cameraFollow ? "on" : "off") : undefined}
            options={[
              { value: "on", label: "An" },
              { value: "off", label: "Aus" },
            ]}
            onChange={(follow) => setPrefs({ cameraFollow: follow === "on" })}
          />
          <TalkChoices prefs={prefs} setPrefs={setPrefs} />
          <Choice
            label="Im Gespräch hineinsprechen"
            hint="Der Mitarbeiter hört auch zu, während er spricht, und verstummt, sobald du redest. Automatisch: mit menschlicher Stimme an; mit der Browser-Stimme am Computer an, am Telefon aus."
            value={prefs?.talkOver}
            options={[
              { value: "auto", label: "Automatisch" },
              { value: "on", label: "An" },
              { value: "off", label: "Aus" },
            ]}
            onChange={(choice) => setPrefs({ talkOver: TALK_OVER.find((option) => option === choice) ?? "auto" })}
          />
          <Choice
            label="Bildschärfe"
            hint="Sparsam schont Akku und Grafikkarte."
            value={prefs?.quality}
            options={[
              { value: "auto", label: "Automatisch" },
              { value: "high", label: "Scharf" },
              { value: "low", label: "Sparsam" },
            ]}
            onChange={(quality) => setPrefs({ quality: quality as StagePrefs["quality"] })}
          />
          <Choice
            label="Sprechblasen"
            hint="Was die Agenten gerade tun, über ihren Köpfen. Welche, stellst du unter Ansicht ein."
            value={prefs ? speakersOf(prefs) : undefined}
            options={[
              { value: "all", label: "Alle" },
              { value: "selected", label: "Auswahl" },
              { value: "none", label: "Keine" },
            ]}
            onChange={(speakers) => setPrefs(withSpeakers(speakers as Speakers))}
          />
          <Choice
            label="Sprechblasen-Dichte"
            hint="Kompakt: über jedem Kopf nur die neuesten drei kurzen Zeilen. Verlauf: alles, die Zeilen steigen bis zum Fensterrand."
            value={prefs?.bubbleDensity}
            options={[
              { value: "compact", label: "Kompakt" },
              { value: "chat", label: "Verlauf" },
            ]}
            onChange={(density) => setPrefs({ bubbleDensity: density === "chat" ? "chat" : "compact" })}
          />
        </ul>
      </Block>
      <Block title="Konto">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 bg-card/60 p-4">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{email}</p>
            <p className="text-xs text-muted-foreground">{owner ? "Owner: darf alles ändern" : "Admin: darf ansehen und arbeiten, Einstellungen ändert der Owner"}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <a href={portalUrl}>
                <ExternalLinkIcon />
                Portal öffnen
              </a>
            </Button>
            <form action="/auth/logout" method="post">
              <Button type="submit" variant="outline" size="sm">
                <LogOutIcon />
                Abmelden
              </Button>
            </form>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">Konten und Einladungen, Anfragen der Website und das öffentliche Portfolio bleiben im Portal.</p>
      </Block>
    </Page>
  );
}
