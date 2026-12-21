import type { ItemSummary } from "../api/types";
import { StatusBadge } from "./StatusBadge";

interface Props {
  items: ItemSummary[];
  total: number;
  loading: boolean;
  error: string | null;
  onDelete: (id: string) => void;
}

export function ItemList({ items, total, loading, error, onDelete }: Props) {
  return (
    <div className="card">
      <h2>
        Saved items <span className="muted">({total})</span>
      </h2>
      {error && <p className="error" role="alert">{error}</p>}
      {loading ? (
        <p className="muted">Loading…</p>
      ) : items.length === 0 ? (
        <p className="muted">Nothing saved yet. Add a note or URL above.</p>
      ) : (
        <ul className="item-list">
          {items.map((item) => (
            <ItemRow key={item.id} item={item} onDelete={onDelete} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ItemRow({ item, onDelete }: { item: ItemSummary; onDelete: (id: string) => void }) {
  const title = item.title || item.url || "Untitled";
  return (
    <li className="item">
      <div className="row between">
        <span className="item-title">
          <span className="source-type">{item.sourceType === "url" ? "🔗" : "📝"}</span>
          {item.url ? (
            <a href={item.url} target="_blank" rel="noreferrer">
              {title}
            </a>
          ) : (
            title
          )}
        </span>
        <span className="row">
          <StatusBadge status={item.status} />
          <button className="link danger" onClick={() => onDelete(item.id)} aria-label={`Delete ${title}`}>
            Delete
          </button>
        </span>
      </div>
      {item.status === "failed" && item.error && <p className="error small">{item.error}</p>}
      {item.contentPreview && <p className="preview">{item.contentPreview}</p>}
      <p className="meta">
        {new Date(item.createdAt).toLocaleString()}
        {item.status === "ready" && ` · ${item.chunkCount} chunk${item.chunkCount === 1 ? "" : "s"}`}
      </p>
    </li>
  );
}
