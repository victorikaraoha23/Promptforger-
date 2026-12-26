type AIErrorShape = Error & { statusCode?: number; responseBody?: unknown; cause?: unknown };

export function getAIErrorMessage(error: unknown, operation: "planning" | "consultation"): string {
  const cause = error instanceof Error ? error as AIErrorShape : null;
  const message = cause?.message ?? String(error ?? "Unknown AI error");
  const name = cause?.name ?? "UnknownError";
  const statusCode = cause?.statusCode;
  const safeLog = {
    name,
    statusCode: statusCode ?? null,
    message: message.replace(/Bearer\s+\S+/gi, "Bearer [redacted]").slice(0, 500),
  };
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
  if (name.includes("NoObjectGenerated") || name.includes("TypeValidation") || /schema|structured output|valid json|pattern/i.test(message)) {
    return "The AI returned a response that did not meet the required project structure. Your brief is safe; retry once, or add a little more detail to the request.";
  }
  if (/timeout|timed out|abort/i.test(message)) {
    return "The AI took too long to respond. Your project was not changed; retry the request.";
  }
  return operation === "planning"
    ? "Planning could not be generated. Your project was not changed; retry in a moment."
    : "The consultation could not be completed. Your project was not changed; retry in a moment.";
}
