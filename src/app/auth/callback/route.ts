import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { resolveAuthCallback } from "@/lib/auth/callback-destination";

const OTP_TYPES = new Set(["signup", "email"]);

function loginRedirect(origin: string, reason: string) {
  const url = new URL("/login", origin);
  url.searchParams.set("auth_error", reason);
  return NextResponse.redirect(url);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = process.env.NEXT_PUBLIC_SITE_URL?.trim() || url.origin;
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const otpType = url.searchParams.get("type");
  const providerError = url.searchParams.get("error_code") || url.searchParams.get("error");

  if (providerError) return loginRedirect(origin, "confirmation_failed");
  if (!code && (!tokenHash || !otpType || !OTP_TYPES.has(otpType))) {
    return loginRedirect(origin, "missing_confirmation_token");
  }

  try {
    const supabase = await createClient();
    const result = await resolveAuthCallback({
      next: url.searchParams.get("next"),
      origin,
      authenticate: () => code
        ? supabase.auth.exchangeCodeForSession(code)
        : supabase.auth.verifyOtp({ token_hash: tokenHash!, type: otpType as "signup" | "email" }),
    });

    if (result.status === "error") {
      console.error("[auth/callback] Supabase rejected an authentication callback", { code: result.code });
      const reason = result.code === "otp_expired" || result.code === "token_expired"
        ? "confirmation_expired"
        : "confirmation_failed";
      return loginRedirect(origin, reason);
    }

    return NextResponse.redirect(result.destination);
  } catch (cause) {
    console.error("[auth/callback] Authentication callback failed", {
      message: cause instanceof Error ? cause.message : "Unknown error",
    });
    return loginRedirect(origin, "auth_unavailable");
  }
}
