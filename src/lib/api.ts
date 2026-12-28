import { NextResponse } from "next/server";
import type { z } from "zod";
import { isRateLimited } from "@/lib/rate-limit";

export function errorResponse(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

type ParsedBody<T> =
  | { data: T; response?: undefined }
  | { data?: undefined; response: NextResponse };

/** Read and validate a JSON body; malformed or invalid input becomes a 400. */
export async function parseBody<T>(
  request: Request,
  schema: z.ZodType<T>
): Promise<ParsedBody<T>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return { response: errorResponse("Nieprawidłowy format danych", 400) };
  }

  const result = schema.safeParse(body);
  if (!result.success) {
    return {
      response: errorResponse(
        result.error.issues[0]?.message ?? "Nieprawidłowe dane",
        400
      ),
    };
  }
  return { data: result.data };
}

/** Returns a 429 response when the client exceeded `limit` requests per minute. */
export function rateLimit(request: Request, action: string, limit: number) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  return isRateLimited(`${action}:${ip}`, limit)
    ? errorResponse("Zbyt wiele prób. Spróbuj ponownie za chwilę.", 429)
    : null;
}

export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  );
}
