import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { desktopCtaEnabled } from "./desktopBoundary.js";

// Tabario fork (TAB-1347): the desktop-app CTA stays off unless opted in.
describe("desktopCtaEnabled", () => {
  it("is off when the variable is unset", () => {
    expect(desktopCtaEnabled({})).toBe(false);
  });

  it("is off for any value other than 1", () => {
    for (const value of ["", "0", "true", "yes", "on"]) {
      expect(desktopCtaEnabled({ HYPERFRAMES_DESKTOP_CTA: value })).toBe(false);
    }
  });

  it("is on only for 1", () => {
    expect(desktopCtaEnabled({ HYPERFRAMES_DESKTOP_CTA: "1" })).toBe(true);
    expect(desktopCtaEnabled({ HYPERFRAMES_DESKTOP_CTA: " 1 " })).toBe(true);
  });

  it("leaves the route unanswered when off, which is what hides Studio's desktop CTA", async () => {
    const app = new Hono();
    const { mountDesktopRoutes } = await import("./desktopRoutes.js");
    if (desktopCtaEnabled({})) mountDesktopRoutes(app, "/tmp/project", { platform: "linux" });
    const res = await app.request("/api/open-in-desktop");
    expect(res.ok).toBe(false);
  });
});
