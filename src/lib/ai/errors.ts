type AIErrorShape = Error & {
  statusCode?: number;
  responseBody?: unknown;
  cause?: unknown;
  finishReason?: string;
  text?: string;
};

export function getAIErrorMessage(error: unknown, operation: "planning" | "consultation" | "change-impact" | "change-approval"): string {
  const cause = error instanceof Error ? error as AIErrorShape : null;
  const message = cause?.message ?? String(error ?? "Unknown AI error");
  const name = cause?.name ?? "UnknownError";
  const statusCode = cause?.statusCode;
  const safeLog = {
    name,
    statusCode: statusCode ?? null,
    finishReason: cause?.finishReason ?? null,
    generatedTextLength: typeof cause?.text === "string" ? cause.text.length : null,
    message: message.replace(/Bearer\s+\S+/gi, "Bearer [redacted]").slice(0, 500),
  };
  // Never log raw model output, prompts, uploaded content, or credentials.
  console.error(`[promptforge:${operation}] AI request failed`, safeLog);

  if (name.includes("GatewayAuthentication") || statusCode === 401 || statusCode === 403 || /authentication.*(required|failed)|unauthorized/i.test(message)) {
    return "The AI service could not authenticate this deployment. Check the project's Vercel AI Gateway OIDC setting and ensure any AI_GATEWAY_API_KEY override is valid or unset.";
  }
  if (statusCode === 402 || /quota|credit balance|payment required|budget exceeded/i.test(message)) {
    return "The AI service has reached its available credit or spending limit. Check the AI Gateway billing and budget settings.";
  }
  if (statusCode === 429 || /rate.?limit|too many requests/i.test(message)) {
    return "The AI service is temporarily rate-limited. Wait a moment and retry.";
  }
  if (operation === "change-approval" && (name.includes("NoObjectGenerated") || name.includes("TypeValidation") || name.includes("ZodError") || /schema|structured output|valid json|pattern/i.test(message))) {
    return "The AI could not produce a valid change package. Your existing blueprint and implementation tasks were not changed. Retry with a narrower change request; if it repeats, inspect the approval error in server logs.";
  }
  if (name.includes("NoObjectGenerated") || name.includes("TypeValidation") || name.includes("ZodError") || /schema|structured output|valid json|pattern/i.test(message)) {
    if (cause?.finishReason === "length") {
      return "The AI response was too long to finish its required structure, even after an automatic retry. Reduce the scope of this planning request and try again. Your project was not changed.";
    }
    return "The AI returned an incomplete or invalid structured response, even after an automatic retry. Your project was not changed. Try again; if it repeats, split the request into smaller parts.";
  }
  if (/timeout|timed out|abort/i.test(message)) {
    return "The AI took too long to respond. Your project was not changed; retry the request.";
  }
  if (operation === "change-impact") return "The change impact assessment could not be completed. Your approved plan and tasks were not changed; retry in a moment. If it repeats, check the AI Gateway deployment configuration.";
  if (operation === "change-approval") return "Change approval could not be completed. Your existing blueprint and implementation tasks were not changed. Retry; if it repeats, inspect the approval error in server logs.";
  return operation === "planning"
    ? "Planning could not be generated. Your project was not changed; retry in a moment."
    : "The consultation could not be completed. Your project was not changed; retry in a moment.";
}
