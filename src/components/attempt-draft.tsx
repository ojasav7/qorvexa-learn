"use client";

import { useEffect, useRef } from "react";

/**
 * Local draft autosave for an assessment. It stores only the learner's own
 * answers in this browser (no server trust change) and restores them after an
 * accidental reload. The server still judges every submission.
 *
 * The status line is written straight to its own node: restoring a draft is a
 * post-mount DOM sync, not application state, so it does not re-render.
 */
export function AttemptDraft({ formId, storageKey }: { formId: string; storageKey: string }) {
  const statusRef = useRef<HTMLParagraphElement | null>(null);

  useEffect(() => {
    const node = statusRef.current;
    const status = (text: string) => {
      if (node) node.textContent = text;
    };
    const form = document.getElementById(formId) as HTMLFormElement | null;
    if (!form) return;

    const saved = localStorage.getItem(storageKey);
    if (saved) {
      try {
        const entries = JSON.parse(saved) as [string, string][];
        for (const [name, value] of entries) {
          const fields = form.elements.namedItem(name);
          if (!fields) continue;
          if (fields instanceof RadioNodeList || fields instanceof HTMLInputElement) {
            const list = fields instanceof RadioNodeList ? [...fields] : [fields];
            for (const field of list) {
              if (!(field instanceof HTMLInputElement)) continue;
              if (field.type === "radio") field.checked = field.value === value;
              if (field.type === "checkbox") {
                const all = entries.filter(([n]) => n === name).map(([, v]) => v);
                field.checked = all.includes(field.value);
              }
            }
          } else if (fields instanceof HTMLTextAreaElement || fields instanceof HTMLSelectElement) {
            fields.value = value;
          }
        }
        status("Restored your saved draft.");
      } catch {
        localStorage.removeItem(storageKey);
      }
    }

    function save() {
      const data = new FormData(form!);
      const entries: [string, string][] = [];
      for (const [name, value] of data.entries()) {
        if (name.startsWith("answer:") && typeof value === "string") entries.push([name, value]);
      }
      if (entries.length === 0) return;
      localStorage.setItem(storageKey, JSON.stringify(entries));
      status(`Draft saved locally at ${new Date().toLocaleTimeString()}.`);
    }

    const timer = window.setInterval(save, 3000);
    const clear = () => localStorage.removeItem(storageKey);
    form.addEventListener("submit", clear);
    return () => {
      window.clearInterval(timer);
      form.removeEventListener("submit", clear);
      save();
    };
  }, [formId, storageKey]);

  return (
    <p ref={statusRef} className="text-xs text-muted" aria-live="polite">
      Answers are saved in this browser every 3 seconds.
    </p>
  );
}
