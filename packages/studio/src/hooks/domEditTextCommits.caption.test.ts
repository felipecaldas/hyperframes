// @vitest-environment happy-dom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  installMarkedEditingAgent,
  offeredPort,
} from "../../../core/src/runtime/editingAgent.test-helpers";
import { openPreviewPortsForTests } from "../player/lib/previewChannel";
import { detachedFakeIframe } from "../player/hooks/timelinePlayerTestHarness";
import {
  findPreviewElementForSelection,
  resolveFoundSelection,
} from "../components/editor/previewSelection";
import { patchElementInHtml } from "@hyperframes/studio-server/source-mutation";
import type { PersistDomEditOperations } from "./domEditCommitTypes";
import { useDomEditTextCommits } from "./useDomEditTextCommits";
import { PARITY_MODES as MODES, type ParityMode } from "../../tests/parityModes";

/**
 * Tabario fork (TAB-1396). Retyping one word of a caption must keep its word
 * spans and their timings (TAB-819), in a sealed preview as in an open one.
 * On v0.10.70 a sealed edit wrote plain text, killing the karaoke, and an open
 * one kept the spans but dropped every word timing at the rich-text boundary.
 */

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PATH = "index.html";
const closers: Array<() => void> = [];
afterEach(() => {
  closers.splice(0).forEach((close) => close());
  document.body.innerHTML = "";
});

function opaqueFrame(): HTMLIFrameElement {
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

function frameShowing(mode: ParityMode, markup: string): HTMLIFrameElement {
  if (mode === "sealed") {
    document.body.innerHTML = markup;
    return opaqueFrame();
  }
  const iframe = document.createElement("iframe");
  document.body.append(iframe);
  iframe.contentDocument!.body.innerHTML = markup;
  return iframe;
}

async function selectCaption(iframe: HTMLIFrameElement, mode: ParityMode) {
  const found =
    mode === "sealed"
      ? await findPreviewElementForSelection(iframe, { id: "caption", sourceFile: PATH }, PATH)
      : iframe.contentDocument!.getElementById("caption");
  return (await resolveFoundSelection(iframe, found!, {
    activeCompositionPath: PATH,
    isMasterView: false,
    skipSourceProbe: true,
  }))!;
}

const CAPTION =
  '<div id="caption" class="clip hf-captions" data-hf-atomic data-active-scale="1.2">' +
  '<span class="hf-caption-word" data-w-start="1.29" data-w-end="1.875" data-pop-scale="1.0000">workflows</span> ' +
  '<span class="hf-caption-word" data-w-start="1.875" data-w-end="2.08" data-pop-scale="0.9500">break</span>' +
  "</div>";

describe.each(MODES)("a caption text edit in a %s preview", (mode) => {
  it("keeps every word span and the timings of the slots it retyped", async () => {
    const page = `<!DOCTYPE html><html><body>${CAPTION}</body></html>`;
    // Stamped as Studio stamps the file before its first edit.
    let file = patchElementInHtml(page, { id: "caption" }, [
      { type: "attribute", property: "seen", value: "1" },
    ]).html;
    const iframe = frameShowing(mode, /<div[^>]*id="caption".*<\/div>/s.exec(file)![0]);
    const selection = await selectCaption(iframe, mode);
    const persist = vi.fn<PersistDomEditOperations>(async (_selection, operations, options) => {
      const saved = patchElementInHtml(file, { id: "caption" }, operations);
      if (!saved.matched) throw new Error("not matched");
      file = saved.html;
      options?.onWritten?.(file);
      return undefined;
    });
    let commits: ReturnType<typeof useDomEditTextCommits> | undefined;
    function Harness() {
      commits = useDomEditTextCommits({
        activeCompPath: PATH,
        previewIframeRef: { current: iframe },
        showToast: vi.fn(),
        reloadPreview: vi.fn(),
        domEditSelection: selection,
        applyDomSelection: vi.fn(),
        refreshDomEditSelectionFromPreview: vi.fn(),
        buildDomSelectionFromTarget: vi.fn(async () => selectCaption(iframe, mode)),
        persistDomEditOperations: persist,
        resolveImportedFontAsset: () => null,
        readOnlyPreview: false,
      });
      return null;
    }
    act(() => createRoot(document.createElement("div")).render(createElement(Harness)));

    expect(selection.textFields).toHaveLength(1);
    await act(() =>
      commits!.handleDomTextCommitForSelection(
        selection,
        "workflows breakX",
        selection.textFields[0]!.key,
      ),
    );
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

    const saved = new DOMParser().parseFromString(file, "text/html");
    const words = Array.from(saved.querySelectorAll("#caption > span"));
    expect(words.map((word) => word.textContent)).toEqual(["workflows", "breakX"]);
    const [untouched, retyped] = words;
    expect(untouched!.getAttribute("class")).toBe("hf-caption-word");
    expect(untouched!.getAttribute("data-w-start")).toBe("1.29");
    expect(untouched!.getAttribute("data-w-end")).toBe("1.875");
    expect(untouched!.getAttribute("data-pop-scale")).toBe("1.0000");
    // The slot's timing stays; emphasis and pop cap belonged to the old word.
    expect(retyped!.getAttribute("data-w-start")).toBe("1.875");
    expect(retyped!.getAttribute("data-w-end")).toBe("2.08");
    expect(retyped!.hasAttribute("data-pop-scale")).toBe(false);
  });
});
