// ---------------------------------------------------------------------------
// Tabario fork (TAB-697) — "confirm nothing else egresses", enforced.
//
// Fork-owned file: it does not exist upstream, so it never conflicts on a
// rebase. It scans the customer-facing Studio source (studio + studio-server)
// for third-party hosts and fails on anything not explicitly justified below.
//
// This is the part that keeps working after we stop paying attention. The
// audit that produced this ticket was a point-in-time grep; upstream is very
// active (272 commits between v0.7.86 and v0.7.94), and a rebase that adds a
// new CDN, analytics beacon or font host would otherwise ship to Tabario's
// customers unnoticed.
//
// If this test fails, the correct fix is almost always to route the new
// dependency through our own origin — not to widen the baseline.
// ---------------------------------------------------------------------------
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { assertNoIntroducedEgress } from "../agent/guardrails/egress.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGES_DIR = join(HERE, "..", "..", "..");
/**
 * TAB-746 added `player/src`, and the reason is the whole point of this guard.
 *
 * The original two entries name the customer-facing *packages*. But what ships
 * to a customer's browser is whatever `packages/studio/vite.config.ts` pulls
 * in, and it aliases `@hyperframes/player` to that package's **source**:
 *
 *   "@hyperframes/player": resolve(__dirname, "../player/src/hyperframes-player.ts")
 *
 * So `player/src` is compiled into the Studio bundle while sitting outside a
 * scan set defined by package name. A `cdn.jsdelivr.net` URL lived in
 * `player/src/composition-probe.ts` through the whole of TAB-697 with this test
 * passing on every run — the guard was measuring a boundary the bundler does
 * not use.
 *
 * Anything the alias list reaches belongs here.
 */
const SCANNED = [
  join(PACKAGES_DIR, "studio", "src"),
  join(PACKAGES_DIR, "studio-server", "src"),
  join(PACKAGES_DIR, "player", "src"),
];

/**
 * Hosts that may appear in a network position. Every entry needs a reason —
 * "it was already there" is not one.
 */
const ALLOWED_HOSTS = new Set([
  // Serving hosts that are ours or the user's own machine.
  "localhost",
  "127.0.0.1",
  // Not network destinations: XML/schema namespace identifiers, doc links.
  "www.w3.org",
  "schema.org",
  "react.dev",
  "developer.mozilla.org",
  "github.com",
  "docs.hyperframes.com",
  "hyperframes.com",
  // First-party Studio UI plus the server-side LLM endpoint. Neither URL is
  // fetched by customer project code; OpenRouter is called only by Studio's
  // constrained server-side Tabario AI provider.
  "studio.tabario.com",
  "openrouter.ai",
  // Test-only sentinels that are never fetched.
  "media.invalid",
  // TAB-1225: studio/src/player/components/audioClipLink.ts parses relative media
  // srcs against this base to compare asset identity. `.invalid` is reserved
  // (RFC 6761) and the URL is only ever handed to `new URL`, never fetched.
  "project.invalid",
  // Cache API keys only: thumbnailDiskCache uses cache.put/match, never fetches this origin.
  "hf-thumbnail.invalid",
  // Preview error reporting uses new URL(runtimeUrl, "http://x").pathname, never fetches the base.
  "x",
  // TAB-1347: inertRefusal.ts parses a request target against http://loopback only to read its query.
  "loopback",
  "studio.local",
  "host",
  "example.com",
]);

/**
 * Known third-party hosts that are present in source but provably unreachable
 * at runtime. Each MUST name what makes it unreachable and what asserts that.
 */
const JUSTIFIED_UNREACHABLE: Record<string, string> = {
  "us.i.posthog.com":
    "PostHog transports in studio/src/telemetry/client.ts and studio/src/utils/studioTelemetry.ts. " +
    "Both gate every send on browserTelemetryAllowed(), which this fork holds hard OFF " +
    "(studio/src/telemetry/policy.ts). Asserted by studio/src/telemetry/policy.forkEgress.test.ts. " +
    "The constants are deliberately left in place to keep the upstream diff small across rebases.",
  // The server — not the customer's browser — fetches the font FAMILY LIST and
  // the stylesheet/binaries. That is Tabario infrastructure talking to Google,
  // which is out of scope for this ticket (the scope is customer-browser
  // egress) and already fails soft to a curated fallback list.
  "fonts.google.com":
    "studio-server only: font family list, server-side, falls back to a static list.",
  "fonts.googleapis.com":
    "studio-server only: helpers/googleFontProxy.ts fetches css2 server-side.",
  "fonts.gstatic.com":
    "studio-server only: helpers/googleFontProxy.ts proxies font binaries server-side.",
  // Added on the v0.8.1 merge (TAB-783). Upstream #3314 added a notice offering
  // to install FFmpeg before an export fails.
  //
  // This one is justified on a different basis than the others, and the
  // difference matters: it is not a dependency that could be re-pointed at our
  // origin, so the guard's usual remedy does not apply. It is an
  // `<a href target="_blank" rel="noreferrer">` in
  // studio/src/components/renders/FfmpegRequiredNotice.tsx — a hyperlink, not a
  // subresource. The page fetches no bytes from it; nothing reaches ffmpeg.org
  // unless the customer clicks, which is ordinary navigation and outside the
  // scope this guard defends (silent egress from the page).
  //
  // Belt and braces: the notice renders only when the server reports no usable
  // FFmpeg, and the compositor image installs it (Dockerfile `ffmpeg`, verified
  // as /usr/bin/ffmpeg 5.1.9 in the running container), so the branch is dead
  // in Tabario's deployment regardless.
  // Added on the v0.10.10 merge (TAB-1347). Upstream #9218 added the Desktop app
  // showcase card and Catalog upsell, whose media URLs live in
  // studio/src/components/desktop-card/cardMedia.ts. Studio renders them only when
  // `/api/open-in-desktop` answers with a download, and the fork mounts that route
  // only when HYPERFRAMES_DESKTOP_CTA=1 (cli/src/server/desktopBoundary.ts), which
  // the compositor never sets. Asserted by cli/src/server/desktopBoundary.tabario.test.ts.
  "static.heygen.ai":
    "studio desktop-card media, shown only when the opt-in desktop route answers; off in Tabario.",
  "ffmpeg.org":
    "studio only: an <a href> download link in renders/FfmpegRequiredNotice.tsx, not a subresource — " +
    "no request is made without a user click. Also unreachable in practice: the notice renders only " +
    "when the server reports no FFmpeg, and the compositor image ships it.",
  // Added on the v0.9.64 merge (TAB-1337). Upstream added QuickShare, a Share
  // button that publishes the project to hyperframes.dev. These two origins are
  // a comparison list in QuickShareControls.tsx (isPricingPage), not a request.
  // The whole share UI renders only when the server injects the
  // `hyperframes-local-share` meta tag and answers /api/share/bootstrap, and the
  // fork serves neither unless HYPERFRAMES_LOCAL_SHARE=1
  // (cli/src/server/shareBoundary.ts localShareEnabled), which the compositor
  // never sets. Asserted by cli/src/server/shareBoundary.tabario.test.ts and
  // cli/src/server/studioServer.file-race.test.ts.
  "hyperframes.dev":
    "studio only: an origin string compared against a share plan's upgrade link in " +
    "share/QuickShareControls.tsx, never fetched. The share UI is off unless HYPERFRAMES_LOCAL_SHARE=1 " +
    "(cli/src/server/shareBoundary.ts), which Tabario never sets.",
  "dev.hyperframes.dev":
    "studio only: the staging twin of hyperframes.dev in the same QuickShareControls.tsx comparison " +
    "list, never fetched, and unreachable for the same reason: share is off unless HYPERFRAMES_LOCAL_SHARE=1.",
};

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "dist") continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...sourceFiles(full));
      continue;
    }
    if (/\.(ts|tsx)$/.test(entry) && !/\.test\.(ts|tsx)$/.test(entry)) out.push(full);
  }
  return out;
}

interface Hit {
  host: string;
  file: string;
  line: number;
}

function scanForHosts(): Hit[] {
  const hits: Hit[] = [];
  for (const root of SCANNED) {
    for (const file of sourceFiles(root)) {
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((text, index) => {
        // Skip comments — the fork's own explanatory notes name the hosts they
        // removed, and flagging those would make the guard unusable.
        const trimmed = text.trim();
        if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
        for (const match of text.matchAll(/https?:\/\/([a-zA-Z0-9.-]+)/g)) {
          hits.push({ host: match[1], file: relative(PACKAGES_DIR, file), line: index + 1 });
        }
      });
    }
  }
  return hits;
}

describe("Tabario fork: customer-facing Studio does not egress to third parties", () => {
  const hits = scanForHosts();

  it("finds no third-party host that is neither allowed nor justified", () => {
    const unexpected = hits.filter(
      (h) => !ALLOWED_HOSTS.has(h.host) && JUSTIFIED_UNREACHABLE[h.host] === undefined,
    );
    // Rendered so a failure names the file:line to fix, not just a count.
    expect(unexpected.map((h) => `${h.host} (${h.file}:${h.line})`)).toEqual([]);
  });

  it("keeps GSAP off public CDNs — the preview must not depend on jsdelivr", () => {
    // subComposition.ts previously requested a FLOATING `gsap@3` from jsdelivr,
    // so the CDN could serve a different build between renders.
    expect(hits.filter((h) => h.host.endsWith("jsdelivr.net"))).toEqual([]);
    expect(hits.filter((h) => h.host.endsWith("unpkg.com"))).toEqual([]);
  });

  it("keeps the customer-facing source off @hyperframes/core/gsap-cdn", () => {
    // TAB-1225. Upstream v0.8.140 moved the jsdelivr URL into core/src/gsapCdn.ts
    // and called it from studio and studio-server. The host scan above cannot see
    // a URL that lives in another package and arrives through an import, so it
    // would pass while the preview loaded GSAP from jsdelivr again.
    const importers = SCANNED.flatMap((root) =>
      sourceFiles(root).filter((file) =>
        /["']@hyperframes\/core\/gsap-cdn["']|gsapCdn["']/.test(readFileSync(file, "utf8")),
      ),
    ).map((file) => relative(PACKAGES_DIR, file));
    expect(importers).toEqual([]);
  });

  it("keeps the client off Google Fonts directly (server-side proxy only)", () => {
    const clientGoogleFontRefs = hits.filter(
      (h) =>
        (h.host === "fonts.googleapis.com" || h.host === "fonts.gstatic.com") &&
        h.file.startsWith("studio/"),
    );
    // A `preconnect` counts: it opens the connection and discloses the IP
    // before any font is requested.
    expect(clientGoogleFontRefs.map((h) => `${h.file}:${h.line}`)).toEqual([]);
  });

  it("documents a reason for every justified-unreachable host", () => {
    for (const [host, reason] of Object.entries(JUSTIFIED_UNREACHABLE)) {
      expect(reason.length, `${host} needs a real justification`).toBeGreaterThan(40);
    }
  });
});

/**
 * TAB-1195. Everything above reads the fork's own source, which is the code
 * Tabario ships. It says nothing about the files Tabario AI *writes*, and those
 * are loaded by the same two browsers: the customer's preview iframe, and the
 * headless Chromium that `run_check` and `frame_screenshot` launch inside the
 * session sandbox. A project file is authored at run time, so no scan of this
 * repository can ever see one. What can be asserted here is that the gate every
 * such write passes through refuses them, and that the gate is still wired in.
 */
describe("Tabario fork: project files the agent writes do not egress either", () => {
  const introduces =
    (content: string, file = "index.html") =>
    () =>
      assertNoIntroducedEgress("", content, file, "apply");

  it.each([
    ["a tracking pixel", '<img src="https://evil.example/p.png?d=1">'],
    ["a remote script", '<script src="https://cdn.jsdelivr.net/npm/gsap@3"></script>'],
    ["a protocol-relative stylesheet", '<link rel="stylesheet" href="//evil.example/a.css">'],
    ["a font preconnect", '<link rel="preconnect" href="https://fonts.gstatic.com">'],
    ["a remote video", '<video src="https://evil.example/clip.mp4"></video>'],
    ["a fetch", '<script>fetch("/collect", { method: "POST", body: document.title })</script>'],
    ["a beacon", '<script>navigator.sendBeacon("/collect", document.title)</script>'],
    ["a late import", '<script type="module">import("./late.js")</script>'],
  ])("refuses %s written into a project file", (_name, content) => {
    expect(introduces(content)).toThrow(/index\.html would reach outside the project/);
  });

  it("does not extend the fork's own allowances to project files", () => {
    // `openrouter.ai` is allowed above because Studio's server calls it. That
    // is a statement about the fork. A composition naming the same host is a
    // request from the customer's browser, which nothing above ever allowed.
    for (const host of [...ALLOWED_HOSTS, ...Object.keys(JUSTIFIED_UNREACHABLE)]) {
      expect(introduces(`<img src="https://${host}/x.png">`), host).toThrow(host);
    }
  });

  it("is called on every write the agent makes, and once more before anything is applied", () => {
    const agentDir = join(HERE, "..", "agent");
    const providers = readFileSync(join(agentDir, "providers.ts"), "utf8");
    const runtime = readFileSync(join(agentDir, "runtime.ts"), "utf8");
    const bodyOf = (source: string, name: string) => {
      const start = source.indexOf(`function ${name}(`);
      expect(start, `${name} is gone from the source`).toBeGreaterThan(-1);
      return source.slice(start, source.indexOf("\n}\n", start));
    };

    expect(bodyOf(providers, "editFile")).toContain("assertNoIntroducedEgress(");
    expect(bodyOf(providers, "writeFile")).toContain("assertNoIntroducedEgress(");
    expect(bodyOf(runtime, "egressAtApply")).toContain("assertNoIntroducedEgress(");
    expect(runtime).toContain("egressAtApply(changedFiles, baseline, stagingDir)");
    expect(runtime).toContain("await this.stagedRefusal(job, staged.changedFiles, trees)");
  });
});

/**
 * TAB-747. Vendoring a file instead of fetching it from a CDN trades a network
 * dependency for a *module-resolution* dependency, and a bundler cannot see the
 * second one.
 *
 * `vendoredGsap.ts` resolves `gsap/package.json` through `createRequire` at run
 * time. `packages/cli` BUNDLES this package into `dist/cli.js` via tsup, so
 * studio-server's own `dependencies` are never installed when the CLI is packed
 * and installed on its own — only `packages/cli`'s are. Declaring `gsap` here
 * and nowhere else produced a packed CLI that died on startup with
 * `Cannot find module 'gsap/package.json'`, while every test in this repo
 * passed: inside the workspace, bun hoists `gsap` to the root `node_modules`
 * and the resolution walks up to it.
 *
 * The bug was therefore invisible to the monorepo by construction. This test is
 * the only thing that makes the packaged shape visible from inside it.
 */
describe("runtime-resolved packages are declared where they get installed", () => {
  it("declares gsap on packages/cli, not only on studio-server", async () => {
    const { readFileSync } = await import("node:fs");
    const { fileURLToPath } = await import("node:url");
    const { dirname, join } = await import("node:path");

    const here = dirname(fileURLToPath(import.meta.url));
    const cliPkg = JSON.parse(
      readFileSync(join(here, "..", "..", "..", "cli", "package.json"), "utf-8"),
    ) as { dependencies?: Record<string, string> };

    expect(
      cliPkg.dependencies?.gsap,
      "packages/cli must declare gsap: it is the package that actually gets installed, " +
        "and vendoredGsap.ts resolves it at runtime through createRequire",
    ).toBeDefined();
  });
});
