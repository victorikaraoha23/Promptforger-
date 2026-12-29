const baseUrl = process.env.PROMPTFORGE_PRODUCTION_URL || "https://promptforger-alpha.vercel.app";
const parsedBaseUrl = new URL(baseUrl);
if (parsedBaseUrl.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(parsedBaseUrl.hostname)) {
  throw new Error("Production smoke tests require HTTPS (HTTP is allowed only for local loopback testing).");
}

const pages = [
  ["/", /PromptForge|Make a plan/i],
  ["/login", /Pick up where you left off/i],
  ["/pricing", /Clear direction before you build/i],
  ["/privacy", /Privacy policy/i],
  ["/terms", /Terms of service/i],
];

for (const [path, expectedContent] of pages) {
  const response = await fetch(new URL(path, parsedBaseUrl), {
    redirect: "manual",
    signal: AbortSignal.timeout(10_000),
    headers: { "user-agent": "PromptForge-production-smoke/1.0" },
  });
  if (response.status !== 200) {
    throw new Error(`${path} returned HTTP ${response.status}; expected 200.`);
  }
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("text/html")) {
    throw new Error(`${path} returned an unexpected content type: ${contentType || "missing"}.`);
  }
  const html = await response.text();
  if (!expectedContent.test(html)) {
    throw new Error(`${path} did not contain its expected page content.`);
  }
  console.log(`PASS ${path} — HTTP 200 and expected page content`);
}

const favicon = await fetch(new URL("/favicon.ico", parsedBaseUrl), {
  redirect: "manual",
  signal: AbortSignal.timeout(10_000),
  headers: { "user-agent": "PromptForge-production-smoke/1.0" },
});
if (favicon.status !== 200 || !(favicon.headers.get("content-type") || "").includes("image/x-icon")) {
  throw new Error(`/favicon.ico returned HTTP ${favicon.status} or an unexpected content type.`);
}
const faviconBytes = new Uint8Array(await favicon.arrayBuffer());
if (faviconBytes.length < 22 || faviconBytes[0] !== 0 || faviconBytes[1] !== 0 || faviconBytes[2] !== 1 || faviconBytes[3] !== 0) {
  throw new Error("/favicon.ico did not return a valid ICO container.");
}
console.log("PASS /favicon.ico — valid ICO asset");

const workspace = await fetch(new URL("/app", parsedBaseUrl), {
  redirect: "manual",
  signal: AbortSignal.timeout(10_000),
  headers: { "user-agent": "PromptForge-production-smoke/1.0" },
});
if (workspace.status !== 307 || !workspace.headers.get("location")?.includes("/login")) {
  throw new Error(`/app returned HTTP ${workspace.status} without the expected login redirect.`);
}
console.log("PASS /app — unauthenticated workspace redirects to login");

const protectedRequests = [
  ["POST", "/api/projects/not-a-project/generate", { stage: "discovery" }],
  ["POST", "/api/projects/not-a-project/consultation", { message: "Smoke test must not create data." }],
  ["GET", "/api/projects/not-a-project/handoff", undefined],
];

for (const [method, path, body] of protectedRequests) {
  const response = await fetch(new URL(path, parsedBaseUrl), {
    method,
    redirect: "manual",
    signal: AbortSignal.timeout(10_000),
    headers: { "content-type": "application/json", "user-agent": "PromptForge-production-smoke/1.0" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (response.status !== 401) {
    throw new Error(`${method} ${path} returned HTTP ${response.status}; expected 401 for an unauthenticated request.`);
  }
  console.log(`PASS ${method} ${path} — unauthenticated request rejected`);
}

console.log("PromptForge production smoke checks passed.");
