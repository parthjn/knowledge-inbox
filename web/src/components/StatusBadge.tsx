import type { ItemStatus } from "../api/types";

const LABELS: Record<ItemStatus, string> = {
  pending: "Queued",
  processing: "Indexing…",
  ready: "Ready",
  failed: "Failed",
};

export function StatusBadge({ status }: { status: ItemStatus }) {
  return <span className={`badge badge-${status}`}>{LABELS[status]}</span>;
}
