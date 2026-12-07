"use client";

import { useState } from "react";
import Link from "next/link";
import { Input, Textarea } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Labeled, selectField, textLink } from "@/src/ui/parts";
import { planNewProject } from "../../factory-actions";
import type { FactoryOptions } from "../../factory-types";

const FALLBACK: Record<string, string> = {
  wish: "Was soll entstehen?",
  name: "Wie heißt das Projekt?",
  profile: "Was für ein Projekt ist es?",
  blueprint: "Womit beginnt es?",
  private: "Privates Repository?",
  groups: "Welche Variablen bekommt es?",
  mode: "In welcher Betriebsart startet es?",
};

/**
 * The questions of the factory (structure plan S7): a sentence, a name, and a few choices with defaults. The API
 * asks them and checks the answers; the kind decides which beginnings there are. Sending this creates nothing: the
 * next page shows the plan.
 */
export function NewProjectForm({ options }: { options: FactoryOptions }) {
  const [profile, setProfile] = useState(options.profiles[0]?.id ?? "");
  const offered = options.blueprints.filter((blueprint) => options.profiles.find((entry) => entry.id === profile)?.blueprints.includes(blueprint.id));
  const [picked, setPicked] = useState("");
  const blueprint = offered.find((entry) => entry.id === picked) ?? offered[0];
  const ask = (id: string) => options.questions.find((question) => question.id === id) ?? { id, label: FALLBACK[id] ?? id, hint: "" };

  return (
    <ActionForm action={planNewProject} className="grid gap-4 rounded-lg border border-border/60 bg-card/60 p-4 @2xl:grid-cols-2" aria-label="Neues Projekt">
      <Labeled label={ask("wish").label} hint={ask("wish").hint} className="@2xl:col-span-2">
        <Textarea name="wish" required minLength={10} maxLength={2000} rows={3} placeholder="Eine Seite, auf der Kunden einen Termin buchen und per E-Mail bestätigt bekommen." />
      </Labeled>
      <Labeled label={ask("name").label} hint={ask("name").hint}>
        <Input name="name" required minLength={2} maxLength={60} autoComplete="off" placeholder="Terminbuch" />
      </Labeled>
      <Labeled label={ask("profile").label} hint={options.profiles.find((entry) => entry.id === profile)?.summary ?? ask("profile").hint}>
        <select name="profile" value={profile} onChange={(event) => setProfile(event.target.value)} className={selectField}>
          {options.profiles.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.label}
            </option>
          ))}
        </select>
      </Labeled>
      <Labeled label={ask("blueprint").label} hint={blueprint?.summary ?? ask("blueprint").hint}>
        <select name="blueprint" value={blueprint?.id ?? ""} onChange={(event) => setPicked(event.target.value)} className={selectField}>
          {offered.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.label}
            </option>
          ))}
        </select>
      </Labeled>
      <Labeled label={ask("mode").label} hint={ask("mode").hint}>
        <select name="mode" defaultValue={options.defaultMode} className={selectField}>
          {options.modes.map((mode) => (
            <option key={mode.id} value={mode.id}>
              {mode.label}
            </option>
          ))}
        </select>
      </Labeled>

      <fieldset className="flex flex-col gap-2 @2xl:col-span-2">
        <legend className="text-sm font-medium">{ask("groups").label}</legend>
        <p className="text-xs text-muted-foreground">
          {ask("groups").hint}
          {blueprint?.needs.length ? ` Diese Art braucht für Dev: ${blueprint.needs.join(", ")}.` : ""}
        </p>
        {options.groups.length ? (
          <ul className="grid gap-2 @2xl:grid-cols-2">
            {options.groups.map((group) => (
              <li key={group.id}>
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" name="groups" value={group.id} className="mt-0.5 size-4 accent-primary" />
                  <span className="min-w-0">
                    {group.name} <span className="text-xs text-muted-foreground">· {group.variables === 1 ? "1 Variable" : `${group.variables} Variablen`}</span>
                    {group.note ? <span className="block text-xs text-muted-foreground">{group.note}</span> : null}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            Im Tresor gibt es noch keine Gruppe.{" "}
            <Link href="/settings/variables" className={textLink}>
              Unter Variablen anlegen
            </Link>
          </p>
        )}
      </fieldset>

      <label className="flex items-start gap-2 text-sm @2xl:col-span-2">
        <input type="checkbox" name="private" defaultChecked className="mt-0.5 size-4 accent-primary" />
        <span>
          {ask("private").label}
          <span className="block text-xs text-muted-foreground">{ask("private").hint}</span>
        </span>
      </label>

      <div className="flex flex-wrap items-center gap-3 @2xl:col-span-2">
        <Submit>Plan ansehen</Submit>
        <p className="text-xs text-muted-foreground">Noch wird nichts angelegt: Der nächste Schritt zeigt, was entsteht und was es kostet.</p>
      </div>
    </ActionForm>
  );
}
