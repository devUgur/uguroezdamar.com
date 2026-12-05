"use client";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, ToggleGroup, ToggleGroupItem } from "@ugur/ui";
import { TALK_LANGUAGES, TALK_VOICES, type StagePrefs } from "../hud/stagePrefs";

interface TalkChoicesProps {
  /** Null until this browser's choices are read. */
  prefs: StagePrefs | null;
  setPrefs: (change: Partial<StagePrefs>) => void;
}

/** Settings → Darstellung: which voice a spoken conversation has, and which language the human voice speaks. */
export function TalkChoices({ prefs, setPrefs }: TalkChoicesProps) {
  return (
    <>
      <li className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-sm font-medium">Stimme im Gespräch</p>
          <p className="text-xs text-muted-foreground">
            Menschlich: ein Sprachmodell auf eigener GPU. Ihr redet wie am Telefon und könnt euch ins Wort fallen; es plaudert nur und hat keine Werkzeuge. Browser: der Mitarbeiter selbst
            antwortet mit seinen Werkzeugen, vorgelesen von der Stimme des Geräts.
          </p>
        </div>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={prefs?.talkVoice ?? ""}
          onValueChange={(next) => {
            const voice = TALK_VOICES.find((option) => option === next);
            if (voice) setPrefs({ talkVoice: voice });
          }}
          aria-label="Stimme im Gespräch"
        >
          <ToggleGroupItem value="human" className="px-2.5">
            Menschlich
          </ToggleGroupItem>
          <ToggleGroupItem value="browser" className="px-2.5">
            Browser
          </ToggleGroupItem>
        </ToggleGroup>
      </li>
      <li className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0 flex-1 basis-64">
          <p id="talk-language" className="text-sm font-medium">
            Sprache im Gespräch
          </p>
          <p className="text-xs text-muted-foreground">Gilt für die menschliche Stimme. Die Stimmen sind erzeugt und gehören niemandem; jede Sprache hat ihre eigenen.</p>
        </div>
        <Select
          value={prefs?.talkLanguage ?? ""}
          onValueChange={(next) => {
            const language = TALK_LANGUAGES.find((option) => option.code === next);
            if (language) setPrefs({ talkLanguage: language.code });
          }}
          disabled={!prefs || prefs.talkVoice !== "human"}
        >
          <SelectTrigger aria-labelledby="talk-language" className="h-9 w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TALK_LANGUAGES.map(({ code, label }) => (
              <SelectItem key={code} value={code} lang={code}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </li>
    </>
  );
}
