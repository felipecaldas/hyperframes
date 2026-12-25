// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { replaceRichText } from "./richTextSanitize";

/**
 * Tabario fork (TAB-1396). Studio re-splits an edited caption into word spans
 * that carry no `data-hf-id` (TAB-819), so upstream's rule, which keeps a
 * word's `data-*` only through its `data-hf-id`, dropped every word timing on
 * every caption edit.
 */
const caption = () => {
  const element = document.createElement("div");
  element.className = "clip hf-captions";
  element.setAttribute("data-hf-atomic", "");
  element.innerHTML =
    '<span id="caption-1-w0" data-hf-id="hf-ioh0" class="hf-caption-word" data-w-start="1.2916666666666667" data-w-end="1.875" data-pop-scale="1.0000">workflows</span> ' +
    '<span id="caption-1-w1" data-hf-id="hf-hght" class="hf-caption-word" data-w-start="1.875" data-w-end="2.0833333333333335" data-pop-scale="0.9500">break</span>';
  return element;
};

// What `serializeCaptionWordSpans` sends for "workflows breakX".
const RESPLIT =
  '<span class="hf-caption-word" data-w-start="1.2916666666666667" data-w-end="1.875" data-pop-scale="1.0000">workflows</span> ' +
  '<span data-w-start="1.875" data-w-end="2.0833333333333335">breakX</span>';

const words = (element: Element) => Array.from(element.querySelectorAll("span"));

describe("caption word data through the rich-text boundary (TAB-1396)", () => {
  it("keeps an untouched word's class, timing and pop scale", () => {
    const element = caption();
    expect(replaceRichText(element, RESPLIT)).toBe(true);
    const [untouched] = words(element);
    expect(untouched?.getAttribute("class")).toBe("hf-caption-word");
    expect(untouched?.getAttribute("data-w-start")).toBe("1.2916666666666667");
    expect(untouched?.getAttribute("data-w-end")).toBe("1.875");
    expect(untouched?.getAttribute("data-pop-scale")).toBe("1.0000");
  });

  it("keeps a retyped word's slot timing and nothing of the old word", () => {
    const element = caption();
    replaceRichText(element, RESPLIT);
    const retyped = words(element)[1];
    expect(retyped?.textContent).toBe("breakX");
    expect(retyped?.getAttribute("data-w-start")).toBe("1.875");
    expect(retyped?.getAttribute("data-w-end")).toBe("2.0833333333333335");
    expect(retyped?.hasAttribute("data-pop-scale")).toBe(false);
    expect(retyped?.hasAttribute("class")).toBe(false);
  });

  it("drops a caption value the text did not hold before the edit", () => {
    const element = caption();
    replaceRichText(
      element,
      '<span data-w-start="9.5" data-w-end="1.875" data-pop-scale="7">workflows</span> <span>break</span>',
    );
    const [pasted] = words(element);
    expect(pasted?.hasAttribute("data-w-start")).toBe(false);
    expect(pasted?.hasAttribute("data-pop-scale")).toBe(false);
    // Both timings or neither: an end the text held does not survive beside a start it did not.
    expect(pasted?.hasAttribute("data-w-end")).toBe(false);
  });

  it("still drops any other data attribute without a known data-hf-id", () => {
    const element = caption();
    replaceRichText(element, '<span data-track="x" data-w-start="1.875">workflows</span>');
    const [word] = words(element);
    expect(word?.hasAttribute("data-track")).toBe(false);
  });
});
