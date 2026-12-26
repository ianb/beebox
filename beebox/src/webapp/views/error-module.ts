/**
 * Build the module a page gets in place of a view that does not load.
 * `viewError` is what `AgentViewRenderer` shows; the component is for a page
 * loaded before that export existed.
 */
export function buildErrorModule(message: string): string {
  const escaped = message.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$/g, "\\$");
  return `export default function ErrorView() {
  return window.__bbxReact.createElement("pre", {style:{color:"red",whiteSpace:"pre-wrap",padding:"1rem"}}, \`${escaped}\`);
}
export const viewError = \`${escaped}\`;
export const name = "Error";
export const description = "Failed to compile";
export const dependencies = [];
export const modes = ["page", "chat"];
`;
}
