/**
 * Keeps one card's cooking file and the screen in step. A tap shows at once
 * and is written behind it; when another device wrote first, the taps not yet
 * saved are applied again on top of what it wrote.
 */
import { applyChange, COOKING_LIFETIME_MS, cookingPath, formatCooking, isExpired, parseCooking, type Cooking, type CookingChange } from "../cooking.js";

/** A file's identity and version, as the view host reports it. */
export interface FileVersion { path: string; size: number; mtimeMs: number; etag: string }

export interface CookingFiles {
  readFile: (path: string) => Promise<string>;
  /** Rejects with an error named `ViewFileConflictError` when the file is not at `expect`. */
  writeFile: (path: string, opts: { content: string; expect?: FileVersion | "absent" }) => Promise<FileVersion>;
}

export interface CookingSnapshot {
  cooking: Cooking | null;
  /** The last save failed; what is shown is on this screen only. */
  unsaved: boolean;
}

const WRITE_ATTEMPTS = 5;

/** A change not yet saved, and when it was made. */
interface PendingChange { change: CookingChange; at: number }

/** The version a refused write reports, null when the file is gone; undefined for any other error. */
function conflictVersion(error: unknown): FileVersion | null | undefined {
  if (!(error instanceof Error) || error.name !== "ViewFileConflictError" || !("current" in error)) return undefined;
  // eslint-disable-next-line no-restricted-syntax -- the host's ViewFileConflictError class is not exported to views; its `current` is documented as ViewFile | null
  return error.current as FileVersion | null;
}

export class CookingSync {
  readonly path: string;
  private readonly files: CookingFiles;
  private readonly onChange: (snapshot: CookingSnapshot) => void;
  private readonly now: () => number;
  /** What the file held when last read or written, and its version. */
  private saved: Cooking | null = null;
  private version: FileVersion | "absent" = "absent";
  private pending: readonly PendingChange[] = [];
  private unsaved = false;
  private queue: Promise<void> = Promise.resolve();

  constructor(options: { cardPath: string; files: CookingFiles; onChange: (snapshot: CookingSnapshot) => void; now?: () => number }) {
    this.path = cookingPath(options.cardPath);
    this.files = options.files;
    this.onChange = options.onChange;
    this.now = options.now ?? Date.now;
  }

  /** Read the file when `listed` is a version not seen yet, or, with no listing, try it once. */
  refresh(listed: FileVersion | undefined): Promise<void> {
    return this.enqueue(async () => {
      if (listed !== undefined && this.version !== "absent" && this.version.etag === listed.etag) return;
      try {
        await this.read(listed ?? "absent");
      } catch (_e) {
        // No file yet, which is how every recipe starts. A write finds out for certain.
        return;
      }
      this.show();
    });
  }

  change(change: CookingChange): Promise<void> {
    this.pending = [...this.pending, { change, at: this.now() }];
    this.show();
    return this.enqueue(() => this.save());
  }

  /** Forget progress that has reached its age while the card stayed open. */
  expire(): void {
    this.dropExpired();
    this.show();
  }

  private enqueue(work: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(work);
    return this.queue;
  }

  private async read(version: FileVersion | "absent"): Promise<void> {
    this.saved = parseCooking(await this.files.readFile(this.path), this.now());
    this.version = version;
  }

  /** Yesterday's marks, saved or not, must not join today's. */
  private dropExpired(): void {
    const now = this.now();
    if (this.saved !== null && isExpired(this.saved, now)) this.saved = null;
    this.pending = this.pending.filter(({ at }) => now - at <= COOKING_LIFETIME_MS);
    if (this.pending.length === 0) this.unsaved = false;
  }

  private withPending(): Cooking | null {
    return this.pending.reduce<Cooking | null>((cooking, { change, at }) => applyChange(cooking, { change, now: at }), this.saved);
  }

  private show(): void {
    this.onChange({ cooking: this.withPending(), unsaved: this.unsaved });
  }

  private async save(): Promise<void> {
    for (let attempt = 0; attempt < WRITE_ATTEMPTS && this.pending.length > 0; attempt += 1) {
      this.dropExpired();
      const sent = this.pending;
      const next = this.withPending();
      if (next === null) return;
      try {
        this.version = await this.files.writeFile(this.path, { content: formatCooking(next), expect: this.version });
        this.saved = next;
        this.pending = this.pending.filter((change) => !sent.includes(change));
        this.unsaved = false;
      } catch (e) {
        if (!await this.recover(e)) break;
      }
    }
    if (this.pending.length > 0) this.unsaved = true;
    this.show();
  }

  /** After a refused write: true when the file was read again and the write is worth repeating. */
  private async recover(error: unknown): Promise<boolean> {
    const current = conflictVersion(error);
    if (current === undefined) return false;
    if (current === null) {
      this.saved = null;
      this.version = "absent";
      return true;
    }
    try {
      await this.read(current);
      return true;
    } catch (_e) {
      return false; // Shown as unsaved; the next tap tries again.
    }
  }
}
