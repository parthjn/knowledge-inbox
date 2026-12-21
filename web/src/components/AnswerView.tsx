import { Fragment, useState } from "react";
import type { Citation, QueryResult } from "../api/types";

/** Renders the answer, turning [n] markers into links to the matching source card. */
export function AnswerView({ result }: { result: QueryResult }) {
  const [highlighted, setHighlighted] = useState<number | null>(null);
  const [showAll, setShowAll] = useState(false);
  const cited = result.sources.filter((s) => s.cited);
  const visible = showAll || cited.length === 0 ? result.sources : cited;

  return (
    <div className="answer">
      <div className="answer-text">
        {result.answer.split(/(\[\d+(?:\s*,\s*\d+)*\])/g).map((part, i) =>
          /^\[\d/.test(part) ? (
            <Fragment key={i}>
              {part
                .slice(1, -1)
                .split(",")
                .map((n) => Number(n.trim()))
                .map((n) => (
                  <a key={n} href={`#source-${n}`} className="cite" onMouseEnter={() => setHighlighted(n)} onMouseLeave={() => setHighlighted(null)}>
                    [{n}]
                  </a>
                ))}
            </Fragment>
          ) : (
            <Fragment key={i}>{part}</Fragment>
          ),
        )}
      </div>
      {result.model && <p className="meta">Answered by {result.model}</p>}

      {result.sources.length > 0 && (
        <>
          <div className="row between">
            <h3>Sources</h3>
            {cited.length > 0 && cited.length < result.sources.length && (
              <button className="link" onClick={() => setShowAll((s) => !s)}>
                {showAll ? "Show cited only" : `Show all ${result.sources.length} retrieved`}
              </button>
            )}
          </div>
          <ol className="sources">
            {visible.map((s) => (
              <SourceCard key={s.n} source={s} highlighted={highlighted === s.n} />
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

function SourceCard({ source, highlighted }: { source: Citation; highlighted: boolean }) {
  return (
    <li id={`source-${source.n}`} className={`source ${highlighted ? "highlighted" : ""} ${source.cited ? "" : "uncited"}`}>
      <div className="row between">
        <strong>
          [{source.n}]{" "}
          {source.url ? (
            <a href={source.url} target="_blank" rel="noreferrer">
              {source.title}
            </a>
          ) : (
            source.title
          )}
        </strong>
        <span className="meta" title="Cosine similarity to your question">
          relevance {source.score.toFixed(2)}
        </span>
      </div>
      <p className="snippet">{source.snippet}</p>
    </li>
  );
}
