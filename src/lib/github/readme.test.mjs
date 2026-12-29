import test from "node:test";
import assert from "node:assert/strict";
import { fetchPublicGitHubReadme } from "./readme.ts";

function responseFrom(chunks) {
  return new Response(new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    },
  }));
}

test("loads a public GitHub README and strips a .git suffix", async () => {
  let requestedUrl = "";
  const result = await fetchPublicGitHubReadme("https://github.com/acme/example.git", {
    fetcher: async (url) => { requestedUrl = String(url); return responseFrom(["Project README"]); },
  });
  assert.equal(result, "Project README");
  assert.equal(requestedUrl, "https://api.github.com/repos/acme/example/readme");
});

test("rejects non-GitHub, non-HTTPS and credential-bearing repository URLs without fetching", async () => {
  let calls = 0;
  const fetcher = async () => { calls += 1; return responseFrom(["not used"]); };
  for (const url of ["http://github.com/acme/repo", "https://evil.example/acme/repo", "https://user:pass@github.com/acme/repo", "https://github.com/acme"]) {
    assert.equal(await fetchPublicGitHubReadme(url, { fetcher }), "");
  }
  assert.equal(calls, 0);
});

test("bounds the upstream response and returns only the configured character limit", async () => {
  let cancelled = false;
  const fetcher = async () => new Response(new ReadableStream({
    pull(controller) { controller.enqueue(new TextEncoder().encode("abcdefghij")); },
    cancel() { cancelled = true; },
  }));
  const result = await fetchPublicGitHubReadme("https://github.com/acme/repo", { maxCharacters: 15, fetcher });
  assert.equal(result, "abcdefghijabcde");
  assert.equal(result.length, 15);
  assert.equal(cancelled, true);
});

test("returns an empty context for missing or failed README responses", async () => {
  assert.equal(await fetchPublicGitHubReadme("https://github.com/acme/repo", { fetcher: async () => new Response(null, { status: 404 }) }), "");
  assert.equal(await fetchPublicGitHubReadme("https://github.com/acme/repo", { fetcher: async () => { throw new Error("network failure"); } }), "");
});
