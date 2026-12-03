import { describe, expect, it } from "vitest";
import * as core from "@hyperframes/core/gsap-cdn";
import * as fork from "./previewGsapNames.js";

// Tabario fork (TAB-1347): the fork copies these out of core so customer-facing
// source never imports the module that holds the CDN root. A copy must not drift.
describe("Tabario fork: preview GSAP names match core's", () => {
  it("keeps the meta and attribute names equal", () => {
    expect(fork.GSAP_BASE_URL_META).toBe(core.GSAP_BASE_URL_META);
    expect(fork.GSAP_PLUGIN_LOAD_ATTR).toBe(core.GSAP_PLUGIN_LOAD_ATTR);
    expect(fork.NO_PATH_TWEEN_META).toBe(core.NO_PATH_TWEEN_META);
  });

  it("detects motionPath the same way", () => {
    for (const script of [
      "gsap.to(el, { motionPath: { path } })",
      'tl.to(el, { "motionPath": [] })',
      "motionPath {",
      "const motionPathLength = 3",
      "",
    ]) {
      expect(fork.namesMotionPath(script), script).toBe(core.namesMotionPath(script));
    }
  });

  it("recognises GSAP core files the same way", () => {
    for (const src of [
      "/api/vendor/gsap@3.15.0/dist/gsap.min.js",
      "https://cdn.jsdelivr.net/npm/gsap@3/dist/gsap.js",
      "gsap-3.12.5.min.js",
      "/vendor/gsap/MotionPathPlugin.min.js",
      "/gsap.min.js?v=1",
      "",
    ]) {
      expect(fork.isGsapCoreUrl(src), src).toBe(core.isGsapCoreUrl(src));
    }
  });
});
