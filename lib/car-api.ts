import { NextResponse } from "next/server";
import { isCarTablesMissing } from "@/lib/db-cars";

/** Consistent error response for car APIs (friendly hint when migration 020 is missing). */
export function carApiError(e: unknown, fallback: string, status = 500) {
  if (isCarTablesMissing(e)) {
    return NextResponse.json(
      { error: "Taxi tables are not set up yet. Run migration 020 in your database, then try again." },
      { status: 503 },
    );
  }
  console.error(e);
  return NextResponse.json({ error: fallback }, { status });
}

export async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json();
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
