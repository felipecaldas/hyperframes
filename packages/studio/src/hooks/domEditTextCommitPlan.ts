/**
 * What a text commit becomes: the operations that go to the file, and the markup
 * the preview is set to.
 *
 * Split out of `useDomEditTextCommits` when the caption re-split pushed that
 * file past the size cap (TAB-819). The hook is about running a commit and
 * recovering when one fails; this is the decision it runs.
 */
import type { PatchOperation } from "../utils/sourcePatcher";
import {
  buildDomEditRichTextPatchOperation,
  buildDomEditTextPatchOperation,
  findElementForSelection,
  serializeCaptionWordSpans,
  serializeDomEditTextFields,
  type DomEditSelection,
  type DomEditTextField,
} from "../components/editor/domEditing";
import { previewFrameOpaque, readPreviewDocumentCopy } from "../player/lib/previewChannel";
import { selectionDataAttribute } from "../components/editor/previewSelection";
import { isAtomicContainer } from "../components/editor/domEditingGroups";
import { isHtmlElement } from "../components/editor/domEditingDom";
import { serializeTextChange } from "../components/editor/domEditTextFieldMarkup";
import { buildTextFieldChildOperations } from "./domEditTextFieldCommitOps";

export interface DomTextCommitPlan {
  usesSerializedTextFields: boolean;
  nextContent: string;
  childOperations: PatchOperation[] | null;
  change: string;
  operations: PatchOperation[];
}

/**
 * The word-span markup for an edited caption, or null for anything else.
 *
 * Kept out of `planDomTextCommit` so that function stays about the text-field
 * model: this is the one question the model cannot answer, because an atomic
 * caption reports a single field and its word spans live only in the DOM.
 */
export function buildCaptionWordSpans(element: HTMLElement, value: string): string | null {
  if (!isAtomicContainer(element)) return null;
  // `isHtmlElement`, never `instanceof HTMLElement`. The caption lives in the
  // preview iframe, so its spans are built by that frame's constructor and are
  // not instances of this one. `instanceof` dropped every child here, silently:
  // the words still came back as spans, so the caption still animated, but with
  // no timings, no class and no pop cap on any of them. Every edit quietly
  // demoted its caption to an even split. `isHtmlElement` tests `nodeType`, so
  // it holds across realms.
  const previousWords = Array.from(element.children).filter(isHtmlElement);
  return serializeCaptionWordSpans(value, previousWords) || null;
}

/**
 * Tabario fork (TAB-1396): the word-span markup for a caption edited in a
 * sealed preview, or null when the preview is open or the selection is not a
 * caption.
 *
 * A sealed selection's element is an inert stand-in with no class and no
 * children, so `buildCaptionWordSpans` on it answered null and the edit was
 * written as plain text, which silently kills the karaoke. The caption's word
 * spans are read from a copy of the preview document instead, the way upstream
 * reads a sealed preview everywhere else. Only for an atomic container, which
 * the stand-in's data attributes tell, so no other text edit waits on a read.
 */
async function buildSealedCaptionWordSpans(
  iframe: HTMLIFrameElement | null,
  selection: DomEditSelection,
  activeCompPath: string | null,
  value: string,
): Promise<string | null> {
  if (!iframe || !selection.handle || !previewFrameOpaque(iframe)) return null;
  if (selectionDataAttribute(selection, "data-hf-atomic") === null) return null;
  return readPreviewDocumentCopy(iframe, (doc) => {
    const caption = doc ? findElementForSelection(doc, selection, activeCompPath) : null;
    return caption ? buildCaptionWordSpans(caption, value) : null;
  });
}

/**
 * Tabario fork (TAB-819, TAB-1396): plans a text commit, re-splitting a
 * caption into its word spans; the hook re-plans in `capture` against the
 * element the preview is showing.
 *
 * The selection can be a document behind: stamping the identity ids
 * rewrites the file, the preview reloads, and the selection still points
 * into the replaced document. Everything else here survives that, because
 * it reads the text-field model rather than the DOM, but a caption's word
 * spans exist only in the DOM. Planned off the stale reference the re-split
 * emitted bare spans, silently dropping every word timing, class and pop
 * cap it exists to carry, and the caption degraded to an even split on
 * every edit.
 *
 * This first plan is the fallback for a preview that cannot be read at
 * all. It keeps the spans rather than writing plain text, which is still
 * the difference between a caption that animates and one that does not.
 */
export async function captionAwarePlanner(
  iframe: HTMLIFrameElement | null,
  plan: {
    landed: DomEditSelection;
    activeCompPath: string | null;
    value: string;
    fieldKey?: string;
  },
): Promise<(element: HTMLElement) => DomTextCommitPlan> {
  const { landed, activeCompPath, value, fieldKey } = plan;
  const nextTextFields = buildNextDomTextFields(landed.textFields, value, fieldKey);
  // A sealed caption never reaches `capture`'s replan (TAB-1396).
  const sealedCaption = await buildSealedCaptionWordSpans(iframe, landed, activeCompPath, value);
  return (element) =>
    planDomTextCommit(
      landed.textFields,
      nextTextFields,
      value,
      sealedCaption ?? buildCaptionWordSpans(element, value),
    );
}

export function buildNextDomTextFields(
  textFields: DomEditTextField[],
  value: string,
  fieldKey?: string,
): DomEditTextField[] {
  if (textFields.length === 0) return [];
  return textFields.map((field) => (field.key === fieldKey ? { ...field, value } : field));
}

export const usesSerializedTextFields = (fields: DomEditTextField[]) =>
  fields.length > 1 || fields.some((field) => field.source === "child");

export function planDomTextCommit(
  originalTextFields: DomEditTextField[],
  nextTextFields: DomEditTextField[],
  plainTextContent: string,
  // An atomic caption is one field but must not be written as one string — see
  // serializeCaptionWordSpans for why plain text silently kills the karaoke.
  captionWordSpans?: string | null,
): DomTextCommitPlan {
  if (captionWordSpans) {
    return {
      usesSerializedTextFields: true,
      nextContent: captionWordSpans,
      change: captionWordSpans,
      childOperations: null,
      operations: [buildDomEditRichTextPatchOperation(captionWordSpans)],
    };
  }
  const serialized =
    usesSerializedTextFields(nextTextFields) || usesSerializedTextFields(originalTextFields);
  const nextContent = serialized
    ? serializeDomEditTextFields(nextTextFields, originalTextFields)
    : plainTextContent;
  const change = serialized ? serializeTextChange(nextTextFields, originalTextFields) : nextContent;
  const childOperations = serialized
    ? buildTextFieldChildOperations(originalTextFields, nextTextFields)
    : null;
  // Per-child operations when the layers still line up one-for-one, and the
  // element's whole markup when they do not.
  //
  // `buildTextFieldChildOperations` can only address children that already
  // exist, so it returns null for any change in how many there are — which is
  // every delete and every add. That used to end here with "Couldn't save this
  // text structure change": the panel offered a remove button and an Add text
  // field row, and neither could ever save. A structure change has one honest
  // operation, which is to write the structure.
  const operations =
    childOperations ??
    (serialized
      ? [buildDomEditRichTextPatchOperation(change)]
      : [buildDomEditTextPatchOperation(nextContent)]);

  return {
    usesSerializedTextFields: serialized,
    nextContent,
    change,
    childOperations,
    operations,
  };
}
