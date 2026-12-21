import { useState, type FormEvent } from "react";
import { ApiError } from "../api/client";
import type { IngestInput } from "../api/types";

type Mode = "note" | "url";

interface Props {
  onSubmit: (input: IngestInput) => Promise<void>;
}

export function IngestForm({ onSubmit }: Props) {
  const [mode, setMode] = useState<Mode>("note");
  const [content, setContent] = useState("");
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const value = mode === "note" ? content : url;
  const canSubmit = value.trim().length > 0 && !submitting;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    const optionalTitle = title.trim() || undefined;
    try {
      await onSubmit(mode === "note" ? { type: "note", content, title: optionalTitle } : { type: "url", url: url.trim(), title: optionalTitle });
      setContent("");
      setUrl("");
      setTitle("");
    } catch (err) {
      // Prefer the server's per-field message ("url: must start with http(s)://") when there is one.
      const fieldMessage = err instanceof ApiError ? err.fieldErrors[mode === "note" ? "content" : "url"] : undefined;
      setError(fieldMessage ?? (err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="card" onSubmit={handleSubmit}>
      <div className="tabs" role="tablist">
        {(["note", "url"] as const).map((m) => (
          <button key={m} type="button" role="tab" aria-selected={mode === m} className={mode === m ? "tab active" : "tab"} onClick={() => { setMode(m); setError(null); }}>
            {m === "note" ? "Note" : "URL"}
          </button>
        ))}
      </div>

      {mode === "note" ? (
        <textarea value={content} onChange={(e) => setContent(e.target.value)} placeholder="Write or paste a note…" rows={5} aria-label="Note content" />
      ) : (
        <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/article" aria-label="URL" />
      )}
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title (optional)" aria-label="Title" maxLength={200} />

      {error && <p className="error" role="alert">{error}</p>}
      <div className="row end">
        <button type="submit" className="primary" disabled={!canSubmit}>
          {submitting ? "Saving…" : mode === "note" ? "Save note" : "Save URL"}
        </button>
      </div>
    </form>
  );
}
