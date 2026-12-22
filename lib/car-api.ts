import { NextResponse } from "next/server";
import { isCarTablesMissing } from "@/lib/db-cars";

/** Consistent error response for car APIs (friendly hint when a taxi migration is missing). */
export function carApiError(e: unknown, fallback: string, status = 500) {
  if (isCarTablesMissing(e)) {
    return NextResponse.json(
      { error: "The taxi database is not up to date. Run migrations 020 to 022 in your database, then try again." },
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
