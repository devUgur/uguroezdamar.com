"use client";

import { Field, FieldLabel, Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@ugur/ui";
import type { ThreadProject } from "../../types";

interface ProjectFieldProps {
  id: string;
  projects: ThreadProject[];
  value: string;
  onChange: (projectId: string) => void;
}

/** On the company level a form asks which project it is for. */
export function ProjectField({ id, projects, value, onChange }: ProjectFieldProps) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>Projekt</FieldLabel>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="h-9 w-full rounded-md px-3">
          <SelectValue placeholder="Projekt wählen" />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {projects.map((project) => (
              <SelectItem key={project.id} value={project.id}>
                {project.name}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  );
}
