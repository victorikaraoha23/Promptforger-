export function getAuthErrorMessage(code?: string | null, fallback?: string | null): string {
  switch (code) {
    case "email_not_confirmed":
      return "Your email address has not been confirmed yet. Resend the confirmation email to continue.";
    case "invalid_credentials":
      return "The email or password is incorrect. Check your details and try again.";
    case "user_already_exists":
    case "email_exists":
      return "An account may already exist for this email. Try signing in or request a fresh confirmation email.";
    case "weak_password":
      return "Choose a stronger password with at least 8 characters.";
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return "Too many email requests were made. Wait a few minutes before trying again.";
    case "otp_expired":
    case "otp_disabled":
    case "token_expired":
      return "This confirmation link has expired or has already been used. Request a new email and use the latest link.";
    case "email_address_invalid":
      return "Enter a valid email address and try again.";
    case "signup_disabled":
      return "New account registration is temporarily unavailable. Please try again later.";
    case "auth_configuration_error":
    case "auth_unavailable":
      return "Authentication is temporarily unavailable on this deployment. Please try again later.";
    case "network_error":
      return "We could not reach the authentication service. Check your connection and try again.";
    default:
      return fallback || "We couldn't complete that request. Please try again.";
  }
}
