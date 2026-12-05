import { notFound } from "next/navigation";
import { WorldLab } from "@/src/features/agents";

export const metadata = { title: "Welt-Labor" };

/** The world without API and sign-in, to look at rooms, figures and behaviour while building them. Only locally. */
export default function LabPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <WorldLab />;
}
