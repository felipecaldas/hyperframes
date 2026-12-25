// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { replaceRichText } from "./richTextSanitize";

const el = (html: string) => {
  const d = document.createElement("div");
  d.innerHTML = html;
  return d;
};

describe("TAB-1388 probe: TAB-811 needs under upstream's replaceRichText", () => {
  it("keeps caption word class and data-w timings on an edit of the word text", () => {
    const p = el(
      '<span class="w hi" data-hf-id="a1" data-w-start="1.25" data-w-end="1.5">Hello</span> <span class="w" data-hf-id="a2" data-w-start="1.5" data-w-end="2">world</span>',
    );
    replaceRichText(
      p,
      '<span class="w hi" data-hf-id="a1" data-w-start="1.25" data-w-end="1.5">Hi</span> <span class="w" data-hf-id="a2" data-w-start="1.5" data-w-end="2">world</span>',
    );
    console.log("RESULT1", p.innerHTML);
    expect(p.querySelector('[data-hf-id="a1"]')?.getAttribute("data-w-start")).toBe("1.25");
    expect(p.querySelector('[data-hf-id="a1"]')?.getAttribute("class")).toContain("hi");
  });
  it("keeps a known id and strips a pasted id and an event handler", () => {
    const p = el('<span id="title-word" data-hf-id="k1">Old</span>');
    replaceRichText(
      p,
      '<span id="title-word" data-hf-id="k1">New</span><span id="evil" onclick="x()">!</span>',
    );
    console.log("RESULT2", p.innerHTML);
    expect(p.innerHTML).toContain('id="title-word"');
    expect(p.innerHTML).not.toContain("evil");
    expect(p.innerHTML).not.toContain("onclick");
  });
});
