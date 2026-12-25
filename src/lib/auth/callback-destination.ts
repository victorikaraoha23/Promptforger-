/**
 * Resolve a post-authentication destination without ever permitting an
 * off-origin redirect. URL parsing is intentional: checking only string
 * prefixes misses control characters that URL() strips during normalization.
 */
export function getSafeAuthDestination(value: string | null, origin: string): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return new URL("/app", origin).toString();
  }

  try {
    const appOrigin = new URL(origin).origin;
    const destination = new URL(value, appOrigin);
    if (destination.origin !== appOrigin || destination.username || destination.password) {
      return new URL("/app", appOrigin).toString();
    }
    return destination.toString();
  } catch {
    return new URL("/app", origin).toString();
  }
}

/**
 * Only resolve a post-login redirect after the supplied authentication exchange
 * succeeds. The injectable exchange keeps the successful callback branch
 * testable without live Supabase credentials.
 */
export async function resolveAuthCallback(input: {
  next: string | null;
  origin: string;
  authenticate: () => Promise<{ error: { code?: string } | null }>;
}): Promise<{ status: "success"; destination: string } | { status: "error"; code?: string }> {
  const result = await input.authenticate();
  if (result.error) return { status: "error", code: result.error.code };
  return {
    status: "success",
    destination: getSafeAuthDestination(input.next, input.origin),
  };
}
