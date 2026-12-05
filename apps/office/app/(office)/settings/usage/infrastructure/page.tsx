import type { Metadata } from "next";
import { InfraPage } from "@/src/features/usage";

export const metadata: Metadata = { title: "Infrastruktur" };

export default function Infra() {
  return <InfraPage />;
}
