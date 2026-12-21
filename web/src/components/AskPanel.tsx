import { useState, type FormEvent } from "react";
import { useAsk } from "../hooks/useAsk";
import { AnswerView } from "./AnswerView";

export function AskPanel({ readyCount }: { readyCount: number }) {
  const [question, setQuestion] = useState("");
  const { state, ask } = useAsk();
  const loading = state.status === "loading";

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (question.trim().length >= 3) void ask(question.trim());
  }

  return (
    <div className="card">
      <h2>Ask your inbox</h2>
      <form className="row" onSubmit={handleSubmit}>
        <input
          className="grow"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={readyCount ? "e.g. What did I save about Rust ownership?" : "Add some content first…"}
          aria-label="Question"
          maxLength={1000}
        />
        <button type="submit" className="primary" disabled={loading || question.trim().length < 3}>
          {loading ? "Thinking…" : "Ask"}
        </button>
      </form>

      {state.status === "error" && <p className="error" role="alert">{state.message}</p>}
      {state.status === "loading" && <p className="muted">Searching your content…</p>}
      {state.status === "success" && <AnswerView result={state.result} />}
    </div>
  );
}
