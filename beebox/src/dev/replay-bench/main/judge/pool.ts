/** Runs the work a few at a time and reports each failure, so one lost answer does not lose the rest. */

/** More failures than this in a row means the model is not answering at all. */
const FAILURES_IN_A_ROW = 4;

export async function eachOf<T>(items: readonly T[], { parallel, work, failure }: { parallel: number; work: (item: T) => Promise<void>; failure: (item: T, error: unknown) => string }): Promise<{ failed: number; notStarted: number }> {
  const waiting = [...items];
  let failed = 0;
  let inARow = 0;
  const worker = async (): Promise<void> => {
    while (inARow < FAILURES_IN_A_ROW) {
      const item = waiting.shift();
      if (item === undefined) return;
      try {
        await work(item);
        inARow = 0;
      } catch (error) {
        failed += 1;
        inARow += 1;
        console.error(`not judged: ${failure(item, error)}`);
      }
    }
  };
  await Promise.all(Array.from({ length: parallel }, worker));
  return { failed, notStarted: waiting.length };
}
