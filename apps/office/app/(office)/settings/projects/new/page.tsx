import type { Metadata } from "next";
import { getFactoryStart, NewProjectPage } from "@/src/features/projects";

export const metadata: Metadata = { title: "Neues Projekt" };

export default async function NewProject() {
  return <NewProjectPage data={await getFactoryStart()} />;
}
