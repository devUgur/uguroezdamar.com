import type { Metadata } from "next";
import { getModelSettings, ModelsPage } from "@/src/features/models";

export const metadata: Metadata = { title: "Modelle & Schlüssel" };

export default async function Models() {
  return <ModelsPage settings={await getModelSettings()} />;
}
