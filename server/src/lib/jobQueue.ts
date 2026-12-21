/**
 * Minimal in-process job queue with a concurrency limit and de-duplication by key.
 *
 * Good enough for a single process: jobs are durable only because their state
 * lives in SQLite (status = pending) and is re-enqueued on startup. A multi-instance
 * deployment would replace this with a real queue (BullMQ/SQS) — see README.
 */
export class JobQueue {
  private readonly waiting: { key: string; run: () => Promise<void> }[] = [];
  private readonly queuedKeys = new Set<string>();
  private active = 0;
  private idleResolvers: (() => void)[] = [];

  constructor(
    private readonly concurrency: number,
    private readonly onError: (key: string, err: unknown) => void,
  ) {}

  /** Enqueues a job unless one with the same key is already waiting. */
  enqueue(key: string, run: () => Promise<void>): void {
    if (this.queuedKeys.has(key)) return;
    this.queuedKeys.add(key);
    this.waiting.push({ key, run });
    this.drain();
  }

  get pending(): number {
    return this.waiting.length + this.active;
  }

  /** Resolves when the queue has no waiting or running jobs (used by tests and shutdown). */
  onIdle(): Promise<void> {
    if (this.pending === 0) return Promise.resolve();
    return new Promise((resolve) => this.idleResolvers.push(resolve));
  }

  private drain(): void {
    while (this.active < this.concurrency && this.waiting.length > 0) {
      const job = this.waiting.shift()!;
      this.queuedKeys.delete(job.key);
      this.active++;
      job
        .run()
        .catch((err) => this.onError(job.key, err))
        .finally(() => {
          this.active--;
          this.drain();
          if (this.pending === 0) this.idleResolvers.splice(0).forEach((r) => r());
        });
    }
  }
}
