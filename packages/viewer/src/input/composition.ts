import { isElement } from "./pointer";

/**
 * Chromium can deliver compositionend without isTrusted after trusted
 * insertCompositionText input. Never trust the final event's text by itself.
 * Pair that notification once with the last actual edit on the same element.
 */
export function watchComposition(doc: Document, onStart?: () => void) {
  let last: { target: Element; data: string; value?: string } | null = null;
  const clear = () => {
    last = null;
  };
  const start = (event: CompositionEvent) => {
    clear();
    if (event.isTrusted) onStart?.();
  };
  const input = (event: Event) => {
    if (!event.isTrusted) return;
    clear();
    const edit = event as InputEvent;
    if (!edit.isComposing || !isElement(edit.target) || !edit.data) return;
    const target = edit.target;
    last = { target, data: edit.data, value: "value" in target ? String(target.value) : undefined };
  };
  doc.addEventListener("compositionstart", start, true);
  doc.addEventListener("input", input, true);
  doc.addEventListener("blur", clear, true);
  return {
    accepts(event: CompositionEvent) {
      const edit = last;
      clear();
      if (event.isTrusted) return true;
      return (
        edit !== null &&
        edit.target === event.target &&
        edit.data === event.data &&
        (!("value" in edit.target) || String(edit.target.value) === edit.value)
      );
    },
    dispose() {
      clear();
      doc.removeEventListener("compositionstart", start, true);
      doc.removeEventListener("input", input, true);
      doc.removeEventListener("blur", clear, true);
    },
  };
}
