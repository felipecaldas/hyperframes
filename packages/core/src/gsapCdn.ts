export const GSAP_CDN_VERSION = "3.15.0";
const GSAP_CDN_BASE_URL = "https://cdn.jsdelivr.net/npm";
export const GSAP_BASE_URL_META = "hyperframes-gsap-base-url";
export const GSAP_PLUGIN_LOAD_ATTR = "data-hf-gsap-plugin";
export const NO_PATH_TWEEN_META = "hf-no-path-tween";

export const namesMotionPath = (script: string) => /motionPath["']?\s*[:{]/.test(script);

const pathOf = (src: string) =>
  URL.canParse(src, "http://localhost/") ? new URL(src, "http://localhost/").pathname : null;

export function isGsapCoreUrl(src: string): boolean {
  return /\/gsap(-\d+(\.\d+)*)?(\.min)?\.js$/i.test(pathOf(src) ?? "");
}

export function motionPathBesideGsap(gsapFile: string): string {
  const path = gsapFile.split(/[?#]/, 1)[0]!;
  return `${path.slice(0, path.lastIndexOf("/") + 1)}MotionPathPlugin.min.js`;
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(hostname);
}

/** An npm-style mirror root; callers choose configuration without coupling this helper to a host. */
export function normalizeGsapBaseUrl(baseUrl?: string): string {
  const value = baseUrl?.trim();
  return value ? absoluteGsapBaseUrl(value) : GSAP_CDN_BASE_URL;
}

// Tabario fork (TAB-1348): the validation half of normalizeGsapBaseUrl, with no
// CDN default. previewMotionPathSrc uses it so the preview path never refers to
// GSAP_CDN_BASE_URL, which keeps the jsdelivr root out of the Studio bundle and
// the runtime IIFE (video-compositor's assert-hyperframes-fork.mjs enforces 0).
function absoluteGsapBaseUrl(value: string): string {
  if (!/^https?:\/\//i.test(value) || !URL.canParse(value) || /[?#]/.test(value)) {
    throw new Error("GSAP base URL must be an absolute HTTP(S) URL without a query or fragment");
  }
  const url = new URL(value);
  if (url.username || url.password) {
    throw new Error("GSAP base URL must not contain credentials");
  }
  if (url.protocol === "http:" && !isLoopbackHost(url.hostname)) {
    throw new Error("GSAP base URL must use HTTPS unless it points at this machine");
  }
  return url.href.replace(/\/+$/, "");
}

/** A same-origin path to the host's bundled GSAP, which holds only GSAP_CDN_VERSION. */
export function normalizeGsapLocalRoot(root: string): string {
  const value = root.trim();
  if (!/^\/(?![/\\])/.test(value) || /[?#\\]/.test(value)) {
    throw new Error("GSAP local root must be a same-origin path such as /vendor/npm");
  }
  const origin = "http://local.invalid";
  const url = new URL(value, origin);
  const path = url.pathname.replace(/\/+$/, "");
  if (url.origin !== origin || !path) {
    throw new Error("GSAP local root must be a same-origin path such as /vendor/npm");
  }
  return path;
}

const gsapVersionOrDefault = (gsapVersion?: string) =>
  gsapVersion && /^\d+(\.\d+)*$/.test(gsapVersion) ? gsapVersion : GSAP_CDN_VERSION;

export function gsapCdnDist(gsapVersion?: string, baseUrl?: string): string {
  const version = gsapVersionOrDefault(gsapVersion);
  if (baseUrl?.trim().startsWith("/")) {
    const root = normalizeGsapLocalRoot(baseUrl);
    return `${version === GSAP_CDN_VERSION ? root : GSAP_CDN_BASE_URL}/gsap@${version}/dist/`;
  }
  return `${normalizeGsapBaseUrl(baseUrl)}/gsap@${version}/dist/`;
}

export function motionPathPluginUrl(gsapVersion?: string, baseUrl?: string): string {
  return `${gsapCdnDist(gsapVersion, baseUrl)}MotionPathPlugin.min.js`;
}

const originOf = (url: string) => (URL.canParse(url) ? new URL(url).origin : "null");

/** The plugin a preview may load: an absolute mirror, the document's own origin, or (`pageOwned`) the page's GSAP. */
export function previewMotionPathSrc(page: {
  gsapFile: string | null;
  mirror?: string | null;
  version?: string;
  documentUrl: string;
  baseUrl: string;
  pageOwned: boolean;
}): string | null {
  const own = originOf(page.documentUrl);
  const mirror = page.mirror?.trim();
  // Tabario fork (TAB-1348): both mirror branches build the URL here instead of
  // through motionPathPluginUrl, whose CDN fallback is unreachable from them but
  // would otherwise bundle the jsdelivr root into every preview. Same URLs.
  if (mirror?.startsWith("/")) {
    if (own === "null") return null;
    const root = normalizeGsapLocalRoot(mirror);
    return new URL(`${root}/gsap@${GSAP_CDN_VERSION}/dist/MotionPathPlugin.min.js`, own).href;
  }
  const version = page.version ?? page.gsapFile?.match(/gsap@([\d.]+)/)?.[1];
  if (mirror) {
    const root = absoluteGsapBaseUrl(mirror);
    return `${root}/gsap@${gsapVersionOrDefault(version)}/dist/MotionPathPlugin.min.js`;
  }
  if (!page.gsapFile || !URL.canParse(page.gsapFile, page.baseUrl)) return null;
  const href = new URL(motionPathBesideGsap(page.gsapFile), page.baseUrl).href;
  return page.pageOwned || (own !== "null" && originOf(href) === own) ? href : null;
}
