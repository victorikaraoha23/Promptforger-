/**
 * Builds an absolute, same-app auth callback URL.
 * NEXT_PUBLIC_SITE_URL is the canonical application origin (set per deploy
 * environment). The browser origin remains a safe fallback for local/preview
 * deployments where the variable is intentionally unset.
 */
export function getAuthRedirectUrl(path: string, currentOrigin: string): string {
  if (!path.startsWith("/") || path.startsWith("//")) {
    throw new Error("Authentication redirect paths must be local application paths.");
  }

  const configuredOrigin = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const current = new URL(currentOrigin);
  // A local browser session must not generate an email link that only works
  // on the developer's machine. Local redirects are opt-in via .env.local.
  const origin = configuredOrigin || (
    current.hostname === "localhost" || current.hostname === "127.0.0.1"
      ? "https://promptforger-alpha.vercel.app"
      : currentOrigin
  );
  let base: URL;

  try {
    base = new URL(origin);
  } catch {
    throw new Error("Authentication redirect URL is invalid. Check NEXT_PUBLIC_SITE_URL.");
  }

  if (base.protocol !== "https:" && base.hostname !== "localhost" && base.hostname !== "127.0.0.1") {
    throw new Error("Authentication redirect URL must use HTTPS.");
  }

  return new URL(path, base.origin).toString();
}
