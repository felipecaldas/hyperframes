import { useState } from "react";
import type { DomEditSelection } from "./domEditing";
import {
  findSelectionElement,
  resolveFoundSelection,
  selectionDataAttribute,
  selectionHasClass,
} from "./previewSelection";
import { previewFrameOpaque, readPreviewDocumentCopy } from "../../player/lib/previewChannel";
import { ColorField } from "./propertyPanelColor";
import { FlatRow } from "./propertyPanelFlatPrimitives";
import { useTrackDesignInput } from "../../contexts/DesignPanelInputContext";
import { useStudioShellContextOptional } from "../../contexts/StudioContext";

/**
 * The karaoke highlight controls for a compiler-emitted caption.
 *
 * A caption container carries its highlight parameters as data attributes
 * (`data-active-color`, `data-rest-color`, `data-active-scale`) that the
 * composition's one shared highlight loop reads at load. So restyling a
 * caption is a plain attribute commit — the same op the timing panel uses —
 * and the preview reload that follows the file write is what re-runs the loop
 * with the new values.
 *
 * Deliberately NOT built on the upstream Caption Designer: that surface keys
 * on `.caption-group` markup and persists to a parallel overrides file, and a
 * compiler-owned caption must keep its style in the compiler's attributes so
 * a regeneration can replay it.
 */

/** The data attributes (without the `data-` prefix) the inspector owns. */
const CAPTION_STYLE_ATTRS = ["active-color", "rest-color", "active-scale"] as const;

/** A caption's colour when its file sets none. Composition data, not Studio chrome. */
const DEFAULT_CAPTION_COLOR = "#ffffff";

const CAPTION_SELECTOR = "[data-hf-atomic].hf-captions";

/**
 * Asked of the selection, never of `selection.element`: in a sealed preview that element is a
 * bare stand-in with no attributes and no classes (TAB-1391), and every caption answered "no".
 */
export function isCaptionSelection(selection: DomEditSelection): boolean {
  return (
    selectionDataAttribute(selection, "data-hf-atomic") !== null &&
    selectionHasClass(selection, "hf-captions")
  );
}

/** The selected caption's style attributes, for committing onto another one. */
export function collectCaptionStyleAttrs(selection: DomEditSelection): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const attr of CAPTION_STYLE_ATTRS) {
    const value = selectionDataAttribute(selection, `data-${attr}`);
    if (value) attrs[attr] = value;
  }
  return attrs;
}

export function captionStyleSummary(selection: DomEditSelection): string {
  const color = selectionDataAttribute(selection, "data-active-color") ?? "default";
  const scale = selectionDataAttribute(selection, "data-active-scale");
  return scale ? `${color} · ×${scale}` : color;
}

type CaptionIdentity = { id: string | null; hfId: string | undefined };
const identityOf = (el: Element): CaptionIdentity => ({
  id: el.id || null,
  hfId: el.getAttribute("data-hf-id") ?? undefined,
});

/**
 * Every caption in the preview. A frame Studio can script is asked directly; a sealed one hands
 * over a copy of its document, and only identities leave it, because the copy is released after
 * the read.
 */
async function captionIdentities(iframe: HTMLIFrameElement): Promise<CaptionIdentity[]> {
  if (!previewFrameOpaque(iframe)) {
    const doc = iframe.contentDocument;
    return doc ? Array.from(doc.querySelectorAll(CAPTION_SELECTOR)).map(identityOf) : [];
  }
  return readPreviewDocumentCopy(iframe, (doc) =>
    doc ? Array.from(doc.querySelectorAll(CAPTION_SELECTOR)).map(identityOf) : [],
  );
}

/**
 * Commit the source caption's style attributes onto every other caption in the
 * document. One commit per caption, sequential on purpose: each commit is an
 * optimistic preview write plus a file persist, and racing them would
 * interleave their save queue. Returns how many captions now carry the style,
 * the source included.
 */
export async function applyCaptionStyleToAll({
  iframe,
  source,
  activeCompositionPath,
  onSetAttributes,
}: {
  iframe: HTMLIFrameElement;
  source: DomEditSelection;
  activeCompositionPath: string | null;
  onSetAttributes: (selection: DomEditSelection, attrs: Record<string, string>) => Promise<void>;
}): Promise<number> {
  const attrs = collectCaptionStyleAttrs(source);
  if (Object.keys(attrs).length === 0) return 0;
  const isMasterView = !activeCompositionPath || activeCompositionPath === "index.html";
  const isSource = (caption: CaptionIdentity) =>
    (caption.hfId !== undefined && caption.hfId === source.hfId) ||
    (caption.id !== null && caption.id === source.id);
  let applied = 1;
  for (const caption of await captionIdentities(iframe)) {
    // A caption with neither identity cannot be found again in a sealed frame, nor told from the source.
    if ((!caption.id && !caption.hfId) || isSource(caption)) continue;
    const found = await findSelectionElement(iframe, caption, activeCompositionPath);
    if (!found) continue;
    const selection = await resolveFoundSelection(iframe, found, {
      activeCompositionPath,
      isMasterView,
      skipSourceProbe: true,
    });
    if (!selection) continue;
    await onSetAttributes(selection, attrs);
    applied += 1;
  }
  return applied;
}

export function FlatCaptionSection({
  element,
  onSetAttribute,
  onSetAttributes,
}: {
  element: DomEditSelection;
  onSetAttribute: (attr: string, value: string) => void | Promise<void>;
  onSetAttributes?: (selection: DomEditSelection, attrs: Record<string, string>) => Promise<void>;
}) {
  const track = useTrackDesignInput();
  const shell = useStudioShellContextOptional();
  const [applying, setApplying] = useState(false);
  const [appliedCount, setAppliedCount] = useState<number | null>(null);

  const read = (attr: (typeof CAPTION_STYLE_ATTRS)[number]) =>
    selectionDataAttribute(element, `data-${attr}`);
  const activeColor = read("active-color") ?? DEFAULT_CAPTION_COLOR;
  const restColor = read("rest-color") ?? DEFAULT_CAPTION_COLOR;
  const activeScale = read("active-scale") ?? "1";

  const applyToAll = async () => {
    const iframe = shell?.previewIframeRef.current;
    if (!iframe || !onSetAttributes) return;
    setApplying(true);
    try {
      const applied = await applyCaptionStyleToAll({
        iframe,
        source: element,
        activeCompositionPath: shell.activeCompPath,
        onSetAttributes,
      });
      if (applied > 0) setAppliedCount(applied);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div data-flat-caption="true" className="flex flex-col gap-1">
      <ColorField
        flat
        label="Active color"
        value={activeColor}
        onCommit={(next) => void onSetAttribute("active-color", next)}
      />
      <ColorField
        flat
        label="Rest color"
        value={restColor}
        onCommit={(next) => void onSetAttribute("rest-color", next)}
      />
      <FlatRow
        label="Pop scale"
        value={activeScale}
        tier={read("active-scale") !== null ? "explicitCustom" : "default"}
        onCommit={(next) => {
          const parsed = Number.parseFloat(next);
          if (!Number.isFinite(parsed) || parsed <= 0) return;
          void onSetAttribute("active-scale", String(parsed));
        }}
      />
      {onSetAttributes && shell && (
        <button
          type="button"
          data-flat-caption-apply-all="true"
          disabled={applying}
          onClick={() => {
            track("button", "Apply to all captions");
            void applyToAll();
          }}
          className="mt-1 border border-panel-hairline bg-panel-bg-soft px-2 py-1.5 text-[11px] text-panel-text-2 transition-colors hover:border-panel-border-input hover:bg-panel-bg disabled:cursor-wait disabled:opacity-50"
        >
          {applying ? "Applying…" : "Apply to all captions"}
        </button>
      )}
      {appliedCount !== null && !applying && (
        <div className="text-[10px] text-panel-text-4">
          Applied to {appliedCount} caption{appliedCount === 1 ? "" : "s"}
        </div>
      )}
    </div>
  );
}
