"use client";

import { useState } from "react";
import { button, input } from "@/components/prose";

type Answer = {
  refused: boolean;
  reason: string | null;
  answer: string;
  citations: { lessonId: string; lessonTitle: string; chunkId: string }[];
  remaining: number;
};

export function TutorBox({ courseId }: { courseId: string }) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function ask(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setAnswer(null);
    try {
      const response = await fetch("/api/tutor", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ courseId, question }),
      });
      const payload = (await response.json()) as Answer & { error?: string };
      if (!response.ok) setError(payload.error ?? "The tutor could not answer that.");
      else setAnswer(payload);
    } catch {
      setError("Network error — check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="tutor-heading" className="rounded-2xl border border-line bg-white p-6">
      <h2 id="tutor-heading" className="text-lg font-bold">
        Course tutor
      </h2>
      <p className="mt-1 text-sm text-muted">Grounded in this course only. If it is not in the lessons, it will say so.</p>
      <form onSubmit={ask} className="mt-3 flex flex-wrap gap-2">
        <label className="sr-only" htmlFor="tutor-question">
          Ask about this course
        </label>
        <input
          id="tutor-question"
          className={`${input} min-w-56 flex-1`}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="e.g. What is lead time?"
          minLength={4}
          required
        />
        <button className={button} type="submit" disabled={busy}>
          {busy ? "Thinking…" : "Ask"}
        </button>
      </form>
      <div aria-live="polite" className="mt-4 space-y-2 text-sm">
        {error && (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-red-800">
            {error}
          </p>
        )}
        {answer?.refused && <p className="rounded-xl bg-accent-soft px-3 py-2 text-ink">{answer.reason}</p>}
        {answer && !answer.refused && (
          <>
            <p className="whitespace-pre-wrap text-ink">{answer.answer}</p>
            {answer.citations.length > 0 && (
              <p className="text-xs text-muted">
                Sources: {answer.citations.map((c) => c.lessonTitle).join(" · ")}
              </p>
            )}
            <p className="text-xs text-muted">{answer.remaining} questions left today</p>
          </>
        )}
      </div>
    </section>
  );
}
