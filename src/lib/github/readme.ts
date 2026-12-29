const DEFAULT_MAX_CHARACTERS = 24_000;
const MAX_README_BYTES = DEFAULT_MAX_CHARACTERS * 4;

/** Fetch a public GitHub README without allowing an unbounded upstream response into memory. */
export async function fetchPublicGitHubReadme(
  repositoryUrl: string,
  options: { maxCharacters?: number; fetcher?: typeof fetch } = {},
): Promise<string> {
  let url: URL;
  try {
    url = new URL(repositoryUrl);
  } catch {
    return "";
  }

  const authority = url.href.split("://", 2)[1]?.split("/", 1)[0] ?? "";
  if (url.protocol !== "https:" || url.hostname !== "github.com" || authority.includes("@") || url.port) return "";
  const segments = url.pathname.split("/").filter(Boolean);
  if (segments.length < 2) return "";
  const [owner, rawRepository] = segments;
  const repository = rawRepository.replace(/\.git$/i, "");
  if (!/^[a-zA-Z0-9_.-]{1,100}$/.test(owner) || !/^[a-zA-Z0-9_.-]{1,100}$/.test(repository)) return "";

  const maxCharacters = Math.max(1, Math.min(options.maxCharacters ?? DEFAULT_MAX_CHARACTERS, DEFAULT_MAX_CHARACTERS));
  const maxBytes = Math.min(maxCharacters * 4, MAX_README_BYTES);
  try {
    const response = await (options.fetcher ?? fetch)(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/readme`,
      {
        headers: { Accept: "application/vnd.github.raw+json", "X-GitHub-Api-Version": "2022-11-28" },
        signal: AbortSignal.timeout(8_000),
        redirect: "error",
      },
    );
    if (!response.ok || !response.body) return "";

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytesRead = 0;
    let result = "";
    try {
      while (bytesRead < maxBytes && result.length < maxCharacters) {
        const { done, value } = await reader.read();
        if (done) break;
        const remaining = maxBytes - bytesRead;
        const chunk = value.byteLength > remaining ? value.subarray(0, remaining) : value;
        bytesRead += chunk.byteLength;
        result += decoder.decode(chunk, { stream: bytesRead < maxBytes });
      }
      if (bytesRead < maxBytes) result += decoder.decode();
      return result.slice(0, maxCharacters);
    } finally {
      if (bytesRead >= maxBytes || result.length >= maxCharacters) await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  } catch {
    return "";
  }
}
