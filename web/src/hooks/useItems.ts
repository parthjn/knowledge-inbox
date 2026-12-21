import { useCallback, useEffect, useState } from "react";
import { api } from "../api/client";
import type { IngestInput, ItemSummary } from "../api/types";

const POLL_INTERVAL_MS = 1500;
const isInFlight = (i: ItemSummary) => i.status === "pending" || i.status === "processing";

/**
 * Owns the list of saved items. Ingestion is async on the server, so while any
 * item is still pending/processing we poll until it settles (ready/failed).
 */
export function useItems() {
  const [items, setItems] = useState<ItemSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const page = await api.listItems();
      setItems(page.items);
      setTotal(page.total);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const hasInFlight = items.some(isInFlight);
  useEffect(() => {
    if (!hasInFlight) return;
    const id = setInterval(() => void refresh(), POLL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [hasInFlight, refresh]);

  /** Submits an item and shows it immediately (status: pending). Throws ApiError on validation failure. */
  const addItem = useCallback(async (input: IngestInput) => {
    const item = await api.ingest(input);
    setItems((prev) => [item, ...prev]);
    setTotal((t) => t + 1);
  }, []);

  const removeItem = useCallback(
    async (id: string) => {
      setItems((prev) => prev.filter((i) => i.id !== id)); // optimistic
      try {
        await api.deleteItem(id);
        setTotal((t) => t - 1);
      } catch (err) {
        setError((err as Error).message);
        void refresh();
      }
    },
    [refresh],
  );

  return { items, total, loading, error, addItem, removeItem, readyCount: items.filter((i) => i.status === "ready").length };
}
