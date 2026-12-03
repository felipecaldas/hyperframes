// Tabario fork (TAB-1347): fork-owned, so it never conflicts on a merge.
//
// v0.10.10 gave Linux a desktop-app download. The Tabario compositor runs Studio
// on Linux, so the `/api/open-in-desktop` route started answering with a
// download, and Studio showed every customer HeyGen's "Install the desktop app"
// pill, the Desktop card and the Catalog upsell, whose videos and posters load
// from static.heygen.ai. Up to v0.9.64 Linux had no download and none of it
// showed. Studio hides all of it when the route does not answer, so the route
// is mounted only on an explicit opt-in.

/** True only when HYPERFRAMES_DESKTOP_CTA is exactly "1" (whitespace trimmed). */
export function desktopCtaEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.HYPERFRAMES_DESKTOP_CTA?.trim() === "1";
}
