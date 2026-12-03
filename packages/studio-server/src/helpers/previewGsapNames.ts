// ---------------------------------------------------------------------------
// Tabario fork (TAB-1347, extends TAB-697 / TAB-1225).
//
// Upstream's preview code reads these names from `@hyperframes/core/gsap-cdn`.
// That module also carries the jsdelivr root and the helpers that fall back to
// it, and the fork's egress guard (forkEgressGuard.test.ts) refuses any import
// of it from customer-facing source. These are the URL-free parts, copied.
// `previewGsapNames.test.ts` pins each one to core's export, so an upstream
// change to a value fails a test instead of drifting silently.
// ---------------------------------------------------------------------------

export const GSAP_BASE_URL_META = "hyperframes-gsap-base-url";
export const GSAP_PLUGIN_LOAD_ATTR = "data-hf-gsap-plugin";
export const NO_PATH_TWEEN_META = "hf-no-path-tween";

export const namesMotionPath = (script: string) => /motionPath["']?\s*[:{]/.test(script);

const pathOf = (src: string) =>
  URL.canParse(src, "http://localhost/") ? new URL(src, "http://localhost/").pathname : null;

export function isGsapCoreUrl(src: string): boolean {
  return /\/gsap(-\d+(\.\d+)*)?(\.min)?\.js$/i.test(pathOf(src) ?? "");
}
