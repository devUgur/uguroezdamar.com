import { Suspense } from "react";
import { notFound } from "next/navigation";
import { OfficeLab } from "@/src/features/agents";

export const metadata = { title: "Office-Labor" };

/** The whole office with sample work, without API and sign-in, to look at the inspector while building it. Only locally. */
export default function OfficeLabPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <Suspense>
      <OfficeLab />
    </Suspense>
  );
}
