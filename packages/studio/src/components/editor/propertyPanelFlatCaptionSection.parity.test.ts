// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  installMarkedEditingAgent,
  offeredPort,
} from "../../../../core/src/runtime/editingAgent.test-helpers";
import { openPreviewPortsForTests } from "../../player/lib/previewChannel";
import { detachedFakeIframe } from "../../player/hooks/timelinePlayerTestHarness";
import { findPreviewElementForSelection, resolveFoundSelection } from "./previewSelection";
import type { DomEditSelection } from "./domEditing";
import {
  applyCaptionStyleToAll,
  captionStyleSummary,
  collectCaptionStyleAttrs,
  isCaptionSelection,
} from "./propertyPanelFlatCaptionSection";
import { PARITY_MODES as MODES, type ParityMode } from "../../../tests/parityModes";

/**
 * Tabario fork (TAB-1395). The Caption panel reads its caption through the
 * selection, so it works on a sealed preview's stand-in as on a live element.
 * On v0.10.70 a sealed selection hid the panel, and "Apply to all" did nothing.
 */

const PATH = "index.html";
const closers: Array<() => void> = [];
afterEach(() => {
  closers.splice(0).forEach((close) => close());
  document.body.innerHTML = "";
});

function frameShowing(mode: ParityMode, markup: string): HTMLIFrameElement {
  if (mode === "sealed") {
    document.body.innerHTML = markup;
    const frame: Record<string, unknown> = {};
    const iframe = detachedFakeIframe(frame);
    Object.defineProperty(iframe, "contentDocument", { value: null });
    Object.defineProperty(frame, "document", {
      get: () => {
        throw new DOMException("blocked", "SecurityError");
      },
    });
    const agent = installMarkedEditingAgent();
    closers.push(openPreviewPortsForTests(iframe, offeredPort));
    closers.push(() => agent.dispose());
    return iframe;
  }
  const iframe = document.createElement("iframe");
  document.body.append(iframe);
  iframe.contentDocument!.body.innerHTML = markup;
  return iframe;
}

async function select(iframe: HTMLIFrameElement, mode: ParityMode, id: string) {
  const found =
    mode === "sealed"
      ? await findPreviewElementForSelection(iframe, { id, sourceFile: PATH }, PATH)
      : iframe.contentDocument!.getElementById(id);
  return (await resolveFoundSelection(iframe, found!, {
    activeCompositionPath: PATH,
    isMasterView: true,
    skipSourceProbe: true,
  }))!;
}

const caption = (index: number, attrs = "") =>
  `<div id="caption-${index}" class="clip hf-captions" data-hf-atomic data-hf-label="Caption ${index + 1}"${attrs}>` +
  `<span id="caption-${index}-w0" class="hf-caption-word">word</span></div>`;

describe.each(MODES)("the Caption panel in a %s preview", (mode) => {
  it("recognises a caption and reads its style", async () => {
    const iframe = frameShowing(
      mode,
      caption(0, ' data-active-color="#3ce6ac" data-rest-color="#ffffff" data-active-scale="1.12"'),
    );
    const selection = await select(iframe, mode, "caption-0");
    expect(isCaptionSelection(selection)).toBe(true);
    expect(collectCaptionStyleAttrs(selection)).toEqual({
      "active-color": "#3ce6ac",
      "rest-color": "#ffffff",
      "active-scale": "1.12",
    });
    expect(captionStyleSummary(selection)).toBe("#3ce6ac · ×1.12");
  });

  it("does not take an atomic block without the caption class for a caption", async () => {
    const iframe = frameShowing(mode, '<div id="card" data-hf-atomic>Card</div>');
    expect(isCaptionSelection(await select(iframe, mode, "card"))).toBe(false);
  });

  it("applies the source style once to every other caption", async () => {
    const iframe = frameShowing(
      mode,
      caption(0, ' data-active-color="#3ce6ac" data-active-scale="1.3"') +
        caption(1, ' data-active-color="#ffd400"') +
        caption(2),
    );
    const source = await select(iframe, mode, "caption-0");
    const commits: Array<{ id: string | undefined; attrs: Record<string, string> }> = [];
    const onSetAttributes = vi.fn(
      async (selection: DomEditSelection, attrs: Record<string, string>) => {
        commits.push({ id: selection.id ?? undefined, attrs });
      },
    );
    const applied = await applyCaptionStyleToAll({
      iframe,
      source,
      activeCompositionPath: PATH,
      onSetAttributes,
    });
    expect(applied).toBe(3);
    expect(commits.map((commit) => commit.id)).toEqual(["caption-1", "caption-2"]);
    for (const commit of commits)
      expect(commit.attrs).toEqual({ "active-color": "#3ce6ac", "active-scale": "1.3" });
  });

  it("applies nothing from a caption with no style", async () => {
    const iframe = frameShowing(mode, caption(0) + caption(1, ' data-active-color="#ffd400"'));
    const onSetAttributes = vi.fn(async () => {});
    const applied = await applyCaptionStyleToAll({
      iframe,
      source: await select(iframe, mode, "caption-0"),
      activeCompositionPath: PATH,
      onSetAttributes,
    });
    expect(applied).toBe(0);
    expect(onSetAttributes).not.toHaveBeenCalled();
  });
});
