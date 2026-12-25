export function redactSensitiveText(value: string): string {
  return value
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[REDACTED PRIVATE KEY]")
    .replace(/\b(?:sk|rk|ghp|github_pat|xox[baprs]|sb_secret|vercel)_[A-Za-z0-9_-]{16,}\b/gi, "[REDACTED TOKEN]")
    .replace(/\bsk-[A-Za-z0-9_-]{16,}\b/gi, "[REDACTED TOKEN]")
    .replace(/\bAIza[0-9A-Za-z_-]{25,}\b/g, "[REDACTED API KEY]")
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED ACCESS KEY]")
    .replace(/\bpostgres(?:ql)?:\/\/[^:\s]+:[^@\s]+@[^\s]+/gi, "[REDACTED DATABASE URL]")
    .replace(/(\b(?:api[_-]?key|secret|password|token|access[_-]?key)\b\s*[:=]\s*["']?)[A-Za-z0-9._~+\/-]{12,}/gi, "$1[REDACTED]")
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[REDACTED JWT]");
}
