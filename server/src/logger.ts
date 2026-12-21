import { pino, type Logger } from "pino";

export type { Logger };

/** JSON logs in production; pretty, human-readable logs when stdout is a TTY. */
export function createLogger(level: string): Logger {
  const pretty = process.stdout.isTTY && process.env.NODE_ENV !== "production";
  return pino({
    level,
    base: { service: "knowledge-inbox" },
    redact: ["req.headers.authorization", "req.headers.cookie"],
    ...(pretty ? { transport: { target: "pino-pretty", options: { translateTime: "SYS:HH:MM:ss" } } } : {}),
  });
}
