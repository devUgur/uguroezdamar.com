"use client";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, ToggleGroup, ToggleGroupItem } from "@ugur/ui";
import { TALK_LANGUAGES, TALK_VOICES, type StagePrefs } from "../hud/stagePrefs";

interface TalkChoicesProps {
  /** Null until this browser's choices are read. */
  prefs: StagePrefs | null;
  setPrefs: (change: Partial<StagePrefs>) => void;
}

/** Settings → Darstellung: who speaks in a spoken conversation, and which language the human voices speak and understand. */
export function TalkChoices({ prefs, setPrefs }: TalkChoicesProps) {
  return (
    <>
      <li className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-sm font-medium">Stimme im Gespräch</p>
          <p className="text-xs text-muted-foreground">
            Mitarbeiter: Er antwortet selbst, mit seinen Werkzeugen und seinem Gedächtnis, in einer menschlichen Stimme, und du kannst ihm ins Wort fallen. Plaudern: ein Sprachmodell, das nur
            redet; ihr sprecht gleichzeitig wie am Telefon. Browser: der Mitarbeiter selbst, erkannt und vorgelesen vom Gerät.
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
          <ToggleGroupItem value="agent" className="px-2.5">
            Mitarbeiter
          </ToggleGroupItem>
          <ToggleGroupItem value="chat" className="px-2.5">
            Plaudern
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
          <p className="text-xs text-muted-foreground">
            Gilt für die menschlichen Stimmen: In dieser Sprache wird gesprochen und verstanden. Die Stimmen sind erzeugt und gehören niemandem; jede Sprache hat ihre eigenen.
          </p>
        </div>
        <Select
          value={prefs?.talkLanguage ?? ""}
          onValueChange={(next) => {
            const language = TALK_LANGUAGES.find((option) => option.code === next);
            if (language) setPrefs({ talkLanguage: language.code });
          }}
          disabled={!prefs || prefs.talkVoice === "browser"}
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
