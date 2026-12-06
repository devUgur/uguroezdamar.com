import type { Metadata } from "next";
import { LimitsPage } from "@/src/features/usage";

export const metadata: Metadata = { title: "Limits" };

export default function Limits() {
  return <LimitsPage />;
}
