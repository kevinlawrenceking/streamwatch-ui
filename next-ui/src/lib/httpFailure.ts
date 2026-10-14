// Port of the Flutter app's HttpFailure.fromResponse message extraction
// (lib/shared/errors/failures/failure.dart) so errors read the same.

const STATUS_FALLBACK: Record<number, string> = {
  400: "Bad request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not found",
  500: "Internal server error",
  502: "Bad gateway",
  503: "Service unavailable",
};

export function messageFromErrorBody(status: number, body: string): string {
  const trimmed = body.trim();
  if (trimmed) {
    try {
      const decoded: unknown = JSON.parse(trimmed);
      if (decoded && typeof decoded === "object" && !Array.isArray(decoded)) {
        const obj = decoded as Record<string, unknown>;
        const err = obj.error;
        if (typeof err === "string" && err) return err;
        if (err && typeof err === "object") {
          const msg = (err as Record<string, unknown>).message;
          return typeof msg === "string" && msg ? msg : "An error occurred";
        }
        if (typeof obj.message === "string" && obj.message) return obj.message;
      } else if (typeof decoded === "string" && decoded) {
        return decoded;
      }
    } catch {
      // Non-JSON body (e.g. a router's plain-text 404); use the fallback.
    }
  }
  return STATUS_FALLBACK[status] ?? `HTTP error ${status}`;
}
