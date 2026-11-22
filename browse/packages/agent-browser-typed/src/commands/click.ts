import { run } from "../runner.ts";

export async function click(selector: string, options: { newTab?: boolean }): Promise<void> {
  const args: string[] = ["click", selector];
  if (options.newTab === true) args.push("--new-tab");
  await run(args);
}
