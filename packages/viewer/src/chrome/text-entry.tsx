import { useEffect, useRef, useState } from "preact/hooks";
import type { Delivery } from "../input/delivery";

export function TextEntry({
  disabled,
  delivery,
  dismiss,
  send,
}: {
  disabled: boolean;
  delivery: Delivery | null;
  dismiss(): void;
  send: (value: string) => number | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [composing, setComposing] = useState(false);
  const [attempt, setAttempt] = useState<number>();
  const field = useRef<HTMLTextAreaElement>(null);
  const own = delivery && delivery.inputId === attempt;
  const busy = !!own && delivery.state === "sending";
  useEffect(() => {
    if (own && delivery.state === "confirmed") {
      setDraft("");
      setOpen(false);
      setAttempt(undefined);
    }
  }, [delivery, own]);
  useEffect(() => {
    if (open) field.current?.focus();
  }, [open]);
  return (
    <>
      <button
        type="button"
        id="text-entry"
        aria-expanded={open}
        disabled={disabled && !open}
        onClick={() => {
          if (!own) dismiss();
          setOpen(!open);
          setComposing(false);
        }}
      >
        Text
      </button>
      {open && (
        <section id="text-composer" role="dialog" aria-label="Send text">
          <label for="text-draft">Send text to the focused field</label>
          <textarea
            ref={field}
            id="text-draft"
            rows={3}
            value={draft}
            readOnly={busy}
            placeholder="Select a field on the remote page first"
            autoComplete="off"
            spellcheck={false}
            onCompositionStart={() => setComposing(true)}
            onCompositionEnd={() => setComposing(false)}
            onInput={(e) => {
              if (own) dismiss();
              setDraft(e.currentTarget.value);
            }}
          />
          <div>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                dismiss();
                setAttempt(undefined);
                setDraft("");
                setComposing(false);
                setOpen(false);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={disabled || composing || busy || draft.length === 0}
              onClick={() => setAttempt(send(draft))}
            >
              Send text
            </button>
          </div>
        </section>
      )}
      {delivery && (!open || own) && (
        <output id="text-status" role="status" data-state={delivery.state}>
          {delivery.state === "sending"
            ? "Sending text…"
            : delivery.state === "confirmed"
              ? "Text confirmed on host"
              : "Text not confirmed. Check the remote field before retrying."}
        </output>
      )}
    </>
  );
}
