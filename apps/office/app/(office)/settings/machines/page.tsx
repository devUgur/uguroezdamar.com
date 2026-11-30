import type { Metadata } from "next";
import { getMachines, MachinesPage } from "@/src/features/machines";

export const metadata: Metadata = { title: "Server & Rechner" };

export default async function Machines() {
  return <MachinesPage data={await getMachines()} />;
}
