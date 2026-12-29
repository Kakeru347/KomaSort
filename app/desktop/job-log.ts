import type { DatabaseSync } from "node:sqlite";

export type JobOutcome = "completed" | "skipped" | "failed" | "cancelled";
const actions = [
  "ingest",
  "copy",
  "sns",
  "xmp",
  "report",
  "graph",
  "list",
  "csv",
];
const count = (n: number) => (Number.isSafeInteger(n) && n >= 0 ? n : 0);

// Persist only an allowlisted action and counters, never paths, filenames,
// arbitrary result strings, or exception messages/stacks.
export class JobLog {
  private completed = 0;
  private skipped = 0;
  private failed = 0;
  private cancelled = 0;
  constructor(
    private action: string,
    private items: number,
    private destinations = 1,
    private excluded = 0,
  ) {}
  record(outcome: JobOutcome) {
    switch (outcome) {
      case "completed":
        this.completed++;
        break;
      case "skipped":
        this.skipped++;
        break;
      case "failed":
        this.failed++;
        break;
      case "cancelled":
        this.cancelled++;
        break;
    }
  }
  save(db: DatabaseSync) {
    db.prepare("INSERT INTO jobs(action,result) VALUES(?,?)").run(
      actions.includes(this.action) ? this.action : "unknown",
      JSON.stringify({
        version: 1,
        items: count(this.items),
        destinations: count(this.destinations),
        excluded: count(this.excluded),
        completed: this.completed,
        skipped: this.skipped,
        failed: this.failed,
        cancelled: this.cancelled,
      }),
    );
  }
}
