// Resolve TypeScript from this package without inheriting the caller’s tsconfig.
import { register } from "tsx/esm/api";
register({ tsconfig: false });
const [command] = process.argv.splice(2, 1);
if (command === "frames") await import("./art/pack.ts");
else if (command === "pose") await import("./art/pose.ts");
else {
  console.error('Usage: node art.mjs frames <name> <drawing.png>… [--fixed] [--holes]\n       node art.mjs pose <drawing.png> "<pose>" --out <pose.png>');
  process.exitCode = 2;
}
