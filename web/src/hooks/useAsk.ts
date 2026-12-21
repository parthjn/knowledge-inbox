import { useCallback, useRef, useState } from "react";
import { api } from "../api/client";
import type { QueryResult } from "../api/types";

type AskState =
  | { status: "idle" }
  | { status: "loading"; question: string }
  | { status: "success"; question: string; result: QueryResult }
  | { status: "error"; question: string; message: string };

/** Asks a question; a newer question cancels the in-flight one so answers can't arrive out of order. */
export function useAsk() {
  const [state, setState] = useState<AskState>({ status: "idle" });
  const controller = useRef<AbortController | null>(null);

  const ask = useCallback(async (question: string) => {
    controller.current?.abort();
    const ctrl = new AbortController();
    controller.current = ctrl;
    setState({ status: "loading", question });
    try {
      const result = await api.query(question, ctrl.signal);
      setState({ status: "success", question, result });
    } catch (err) {
      if (ctrl.signal.aborted) return;
      setState({ status: "error", question, message: (err as Error).message });
    }
  }, []);

  return { state, ask };
}
