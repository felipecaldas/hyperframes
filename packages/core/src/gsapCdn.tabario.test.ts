// Tabario fork (TAB-1348). previewMotionPathSrc builds its mirror URLs without
// going through motionPathPluginUrl, so the jsdelivr root stays out of the
// preview bundles. This pins that the URLs are exactly the ones upstream's
// motionPathPluginUrl produces for the same inputs.
import { describe, expect, it } from "vitest";
import { motionPathPluginUrl, previewMotionPathSrc } from "./gsapCdn";

const ORIGIN = "http://localhost:3000";
const page = (mirror: string, version?: string) => ({
  gsapFile: "vendor/gsap.min.js",
  mirror,
  version,
  documentUrl: `${ORIGIN}/api/projects/p/preview`,
  baseUrl: `${ORIGIN}/api/projects/p/preview`,
  pageOwned: true,
});

describe("fork: previewMotionPathSrc matches motionPathPluginUrl", () => {
  it.each(["3.15.0", "3.14.2", undefined, "not-a-version"])(
    "same-origin mirror, page gsap %s",
    (version) => {
      expect(previewMotionPathSrc(page("/api/vendor", version))).toBe(
        new URL(motionPathPluginUrl("3.15.0", "/api/vendor"), ORIGIN).href,
      );
    },
  );

  it.each(["3.15.0", "3.14.2", undefined, "not-a-version"])(
    "absolute mirror, page gsap %s",
    (version) => {
      expect(previewMotionPathSrc(page("https://mirror.example/npm/", version))).toBe(
        motionPathPluginUrl(version, "https://mirror.example/npm/"),
      );
    },
  );

  it("still refuses an insecure or credentialed absolute mirror", () => {
    expect(() => previewMotionPathSrc(page("http://mirror.example/npm"))).toThrow();
    expect(() => previewMotionPathSrc(page("https://u:p@mirror.example/npm"))).toThrow();
  });

  it("returns null for a same-origin mirror on an opaque document", () => {
    expect(previewMotionPathSrc({ ...page("/api/vendor"), documentUrl: "about:blank" })).toBeNull();
  });
});
