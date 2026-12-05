import type { Metadata } from "next";
import { getQuality, QualityPage } from "@/src/features/quality";

export const metadata: Metadata = { title: "Qualität" };

export default async function Quality({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  return <QualityPage {...await getQuality((await searchParams).days)} />;
}
