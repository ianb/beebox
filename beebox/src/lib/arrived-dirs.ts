import * as fsp from "node:fs/promises";
import * as path from "node:path";
import type { FileChangeThrottle } from "./file-change-throttle.js";

/** What {@link ArrivedDirs} needs from the watcher that owns it. */
interface ArrivedDirsOptions {
  /** How many announced directories to remember. */
  maxDirs: number;
  throttle: FileChangeThrottle;
  ignored: (absPath: string) => boolean;
  isClosed: () => boolean;
  emit: (absPath: string) => void;
}

/**
 * For a recursive watch: announces what a directory already held when it
 * appeared. Moving a populated tree into the box is one event, for the tree's
 * top; nothing else reports its files. A directory made and then filled does
 * report them, and the throttle folds the repeats together. Bounded by the
 * notification budget: entries past it could only be dropped.
 */
export class ArrivedDirs {
  /** Directories whose contents were announced, by inode. */
  private readonly announced = new Map<string, number>();

  constructor(private readonly opts: ArrivedDirsOptions) {}

  async announce(absPath: string): Promise<void> {
    const { throttle, ignored, isClosed, emit } = this.opts;
    if (this.announced.size >= this.opts.maxDirs) this.announced.clear();
    for (const queue = [absPath]; queue.length > 0;) {
      const dir = queue.shift() ?? absPath;
      // `lstat`: a symlink must not pull an outside tree in.
      const stat = await fsp.lstat(dir).catch(() => null);
      if (stat === null || !stat.isDirectory()) {
        this.forget(dir);
        continue;
      }
      const known = this.announced.get(dir);
      if (known === stat.ino) continue;
      if (known !== undefined) this.forget(dir);
      this.announced.set(dir, stat.ino);
      const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (isClosed()) return;
        const child = path.join(dir, entry.name);
        if (ignored(child)) continue;
        emit(child);
        if (throttle.isFull()) {
          throttle.reportLimit();
          return;
        }
        if (entry.isDirectory()) queue.push(child);
      }
    }
  }

  /**
   * Forget `dir` and everything below it, once it is gone or replaced. The tree
   * can change while it is outside the box, where no event comes from, and its
   * directories keep their inodes when it is moved back.
   */
  private forget(dir: string): void {
    const prefix = dir + path.sep;
    for (const announced of this.announced.keys()) {
      if (announced === dir || announced.startsWith(prefix)) this.announced.delete(announced);
    }
  }
}
