import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LabIntroPage } from "@/src/features/lab-intro";

// R4 prototype of the intro and the cross-section. It never exists in a production build.
export const metadata: Metadata = {
  title: "Lab · Intro",
  robots: { index: false, follow: false },
};

export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <LabIntroPage />;
}
