import type { NextRequest } from "next/server";
import { exportUsage } from "@/src/features/usage";

/** The filtered model calls as a file. */
export async function GET(request: NextRequest) {
  return exportUsage(Object.fromEntries(request.nextUrl.searchParams));
}
