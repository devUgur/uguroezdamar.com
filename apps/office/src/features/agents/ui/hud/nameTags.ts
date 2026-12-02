import type { NameTags } from "./stagePrefs";

/** The steps of the name tags, short for the settings and spelled out for the view menu. */
export const NAME_TAG_CHOICES: readonly { value: NameTags; label: string; long: string }[] = [
  { value: "selected", label: "Auswahl", long: "Nur Auswahl und Maus" },
  { value: "work", label: "Wer arbeitet", long: "Auch wer arbeitet oder wartet" },
  { value: "all", label: "Alle", long: "Alle Namen" },
  { value: "none", label: "Keine", long: "Keine" },
];
