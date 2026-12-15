/** Console/log channel a line came from; `hint` is a headless performance hint (a cost, not a mistake). */
export type LogLevel = "log" | "warn" | "error" | "hint";

/**
 * The runtime object a run's surface talks back to: log lines and snapshot requests
 * are recorded against whatever tick is currently executing.
 */
export interface SketchHost {
  recordLog(entry: { level: LogLevel; message: string }): void;
  /** A warning the figure raised: every call, so the run can count the ticks; the first for a key and line is named. */
  recordSketchWarning(entry: { key: string; at: string; message: string }): void;
  requestSnapshot(label: string | undefined): void;
}
