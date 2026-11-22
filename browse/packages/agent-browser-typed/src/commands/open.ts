import { run } from "../runner.ts";

export async function open(url: string): Promise<void> {
  await run(["open", url]);
}
