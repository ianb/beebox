import { run } from "../runner.ts";

export async function press(key: string): Promise<void> {
  await run(["press", key]);
}
