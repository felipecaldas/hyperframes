// ---------------------------------------------------------------------------
// Tabario fork (TAB-697, re-established in TAB-1347).
//
// Fork-owned file. Up to v0.9.64 the fork pinned the MotionPathPlugin URL to
// our own origin inside studio/src/utils/gsapSoftReload.ts. v0.10.10 moved that
// logic into @hyperframes/core/runtime/soft-reload, which builds the URL from
// the preview's `hyperframes-gsap-base-url` meta. studio-server's preview route
// emits that meta as "/api/vendor" (resolvePreviewGsap in routes/preview.ts).
//
// This test pins the contract the fork now relies on: with that meta, the
// plugin is fetched from the preview's own origin, at the vendored route
// studio-server serves, and never from a CDN, whatever gsap version the
// composition itself loaded.
// ---------------------------------------------------------------------------
import { describe, expect, it } from "vitest";
import { previewMotionPathSrc } from "@hyperframes/core/gsap-cdn";

const ORIGIN = "http://localhost:3000";

describe("fork: MotionPathPlugin stays on the preview origin", () => {
  it.each(["3.15.0", "3.14.2", undefined])(
    "loads the plugin from /api/vendor for page gsap %s",
    (version) => {
      const src = previewMotionPathSrc({
        gsapFile: "https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js",
        mirror: "/api/vendor",
        version,
        documentUrl: `${ORIGIN}/api/projects/p/preview`,
        baseUrl: `${ORIGIN}/api/projects/p/preview`,
        pageOwned: true,
      });
      expect(src).not.toBeNull();
      const url = new URL(src!);
      expect(url.origin).toBe(ORIGIN);
      expect(url.pathname).toMatch(/^\/api\/vendor\/gsap@[\d.]+\/dist\/MotionPathPlugin\.min\.js$/);
      expect(src).not.toContain("jsdelivr");
    },
  );
});
