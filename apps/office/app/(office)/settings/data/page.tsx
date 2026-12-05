import type { Metadata } from "next";
import { DataPage, getData } from "@/src/features/data";

export const metadata: Metadata = { title: "Datenbank" };

export default async function Data() {
  return <DataPage {...await getData()} />;
}
