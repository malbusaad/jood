import { currentLang } from "../lib/i18n";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

/** JSON fetch against the same-origin API. Throws ApiError with the server's Arabic message. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    credentials: "same-origin",
    ...init,
    headers: {
      Accept: "application/json",
      // Guests on the English site get English messages; the owner's pages never send it.
      ...(currentLang() === "en" && /^\/api\/(public|guest)\//.test(path) ? { "X-Lang": "en" } : {}),
      ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers },
  });
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, body?.error ?? (currentLang() === "en" ? "Could not reach the server" : "تعذر الاتصال بالخادم"), body?.details);
  return body as T;
}
