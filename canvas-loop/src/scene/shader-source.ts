// A shader effect's WGSL text (`effects.shader.code`), checked at the call and
// prepared for the GPU: a small lexer, the constructs an author may not use,
// the loop guard injected into every loop body, and the layout of the declared
// inputs. Pure: no GPU. WGSL has no string literals, so comments are the only
// text a token scan must skip.
import { SketchUsageError } from "../core/errors.js";

/** The longest shader text the call accepts. */
export const MAX_SHADER_CHARS = 16_384;
/** The most inputs one shader declares. */
export const MAX_SHADER_INPUTS = 16;

export type ShaderInputs = Readonly<Record<string, number | readonly number[]>>;

interface Token {
  readonly text: string;
  readonly at: number;
  readonly line: number;
}

const DERIVATIVES = new Set(["dpdx", "dpdy", "fwidth"].flatMap((d) => [d, `${d}Coarse`, `${d}Fine`]));
const DIRECTIVES = new Set(["enable", "requires", "diagnostic", "override"]);
/** Built-in names the generated wrapper uses, in either variant (shader-user-wgsl.ts): a module-scope declaration of one would change what the wrapper reads. */
const WRAPPER_NAMES = new Set(["floor", "textureLoad", "clamp", "bitcast", "atomicOr", "atomic", "array", "bool", "f32", "i32", "u32", "vec2f", "vec3f", "vec4f", "vec2i", "Pixel", "Inputs", "inputs"]);
const TYPE_NAMES = new Set(["atomic", "array", "bool", "f32", "i32", "u32", "vec2f", "vec3f", "vec4f", "vec2i"]);
const DECLARES = new Set(["fn", "struct", "alias", "const", "var", "let"]);

/** `code` with every comment (nested block comments too) replaced by spaces, line breaks kept, so offsets and lines stay. */
function stripComments(code: string): string {
  let out = "";
  let depth = 0;
  for (let i = 0; i < code.length; i++) {
    const two = code.slice(i, i + 2);
    if (depth === 0 && two === "//") {
      // A line comment ends at any line break; only ASCII reaches here (`checkShaderCode`), so LF or CR.
      const end = code.slice(i).search(/[\n\r]/);
      const stop = end === -1 ? code.length : i + end;
      out += " ".repeat(stop - i);
      i = stop - 1;
    } else if (two === "/*") {
      depth++;
      out += "  ";
      i++;
    } else if (depth > 0 && two === "*/") {
      depth--;
      out += "  ";
      i++;
    } else {
      const c = code[i] ?? "";
      out += depth > 0 && c !== "\n" ? " " : c;
    }
  }
  return out;
}

/** Identifiers, numbers, `->`, and single punctuation characters, with their offsets and lines (1-based). */
function tokenize(stripped: string): Token[] {
  const tokens: Token[] = [];
  const re = /[A-Z_a-z]\w*|\d[\w.]*|->|\S/g;
  let line = 1;
  let last = 0;
  for (let m = re.exec(stripped); m !== null; m = re.exec(stripped)) {
    for (let i = last; i < m.index; i++) if (stripped[i] === "\n") line++;
    last = m.index;
    tokens.push({ text: m[0], at: m.index, line });
  }
  return tokens;
}

function refuse(line: number, detail: string): SketchUsageError {
  return new SketchUsageError({ detail: `effects.shader.code line ${line}: ${detail}` });
}

/** The keyword declaring `tokens[i]`, if it is a declared name (`var<private> x` included). */
function declaredBy(tokens: readonly Token[], i: number): string {
  const prev = tokens[i - 1]?.text ?? "";
  if (prev !== ">") return prev;
  return tokens[i - 4]?.text === "var" ? "var" : "";
}

/** Why `tokens[i]` is not allowed in a shader, or undefined. */
function refusal(tokens: readonly Token[], i: number): string | undefined {
  const t = tokens[i]?.text ?? "";
  if (t === "@") return `\`@${tokens[i + 1]?.text ?? ""}\` is not allowed: no attributes, bindings or entry points; read values through \`inputs\``;
  if (DIRECTIVES.has(t)) return `\`${t}\` is not allowed: no directives or overrides`;
  if (t === "var" && tokens[i + 1]?.text === "<") {
    const space = tokens[i + 2]?.text ?? "";
    if (space !== "private" && space !== "function") return `\`var<${space}>\` is not allowed: only \`private\` and \`function\` variables; read values through \`inputs\``;
  }
  if (t.startsWith("texture_") || t === "sampler" || t === "sampler_comparison") return `\`${t}\` is not allowed: a shader reads only its own pixel`;
  if (DERIVATIVES.has(t)) return `\`${t}\` is not allowed: derivatives depend on where the layer starts, so a moving group would shimmer; compute from \`px.pos\` and \`px.size\``;
  if (t === "discard") return "`discard` is not allowed: the shader keeps each pixel's alpha";
  if (t.startsWith("cl_")) return `\`${t}\`: names starting with \`cl_\` are reserved`;
  return undefined;
}

/** Throw a `SketchUsageError` naming the line when `code` uses something a shader effect may not, or lacks `fn shade(`. */
export function checkShaderCode(code: string): void {
  if (code.length > MAX_SHADER_CHARS) throw new SketchUsageError({ detail: `effects.shader.code is ${code.length} characters; the most is ${MAX_SHADER_CHARS}` });
  // ASCII only, so the lexer's identifiers and line breaks are WGSL's.
  // A CR only before LF, so lines are counted at LF.
  const odd = /[^\t\n\r\u0020-\u007E]|\r(?!\n)/.exec(code);
  if (odd !== null) throw refuse(code.slice(0, odd.index).split("\n").length, `character U+${(odd[0].codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")} is not allowed: write the shader in ASCII, lines ending in LF or CRLF`);
  const tokens = tokenize(stripComments(code));
  let depth = 0;
  for (const [i, t] of tokens.entries()) {
    depth += t.text === "{" ? 1 : t.text === "}" ? -1 : 0;
    // Type names at any depth: the loop guard returns `T()`, which a local of that name would hide.
    const reserved = TYPE_NAMES.has(t.text) || (depth === 0 && WRAPPER_NAMES.has(t.text));
    const why = refusal(tokens, i) ?? (reserved && DECLARES.has(declaredBy(tokens, i)) ? `\`${t.text}\` cannot be declared${TYPE_NAMES.has(t.text) ? "" : " at module scope"}: the code around \`shade\` uses that name` : undefined);
    if (why !== undefined) throw refuse(t.line, why);
  }
  const shade = tokens.some((t, i) => t.text === "fn" && tokens[i + 1]?.text === "shade" && tokens[i + 2]?.text === "(");
  if (!shade) throw new SketchUsageError({ detail: "effects.shader.code must define `fn shade(px: Pixel) -> vec3f`" });
}

type Frame = "fn" | "loop" | "continuing" | "other";

/**
 * `code` with a guard at the start of every loop body, on the same line: `if (cl_step()) { return T(); }`, `T` the
 * enclosing function's return type (`return;` without one), or `break` for a loop inside a `continuing` block, where
 * WGSL forbids `return`. `cl_step()` (the prelude's) counts the pixel's iterations and says when they pass the limit.
 */
export function guardLoops(code: string): string {
  const stripped = stripComments(code);
  const tokens = tokenize(stripped);
  const inserts: { at: number; text: string }[] = [];
  const stack: Frame[] = [];
  let pending: Frame | undefined;
  let ret = "";
  let arrow: number | undefined;
  for (const t of tokens) {
    if (t.text === "fn" && stack.length === 0) {
      pending = "fn";
      arrow = undefined;
    } else if (t.text === "->" && pending === "fn") arrow = t.at + 2;
    else if (t.text === "for" || t.text === "while" || t.text === "loop") pending = "loop";
    else if (t.text === "continuing") pending = "continuing";
    else if (t.text === "{") {
      const kind = pending ?? "other";
      pending = undefined;
      if (kind === "fn") ret = arrow === undefined ? "" : stripped.slice(arrow, t.at).replaceAll(/\s+/g, " ").trim();
      if (kind === "loop") {
        const exit = stack.includes("continuing") ? "break;" : ret === "" ? "return;" : `return ${ret}();`;
        inserts.push({ at: t.at + 1, text: ` if (cl_step()) { ${exit} }` });
      }
      stack.push(kind);
    } else if (t.text === "}") stack.pop();
  }
  let out = code;
  for (const ins of inserts.toReversed()) out = out.slice(0, ins.at) + ins.text + out.slice(ins.at);
  return out;
}

/** The declared inputs as a WGSL struct (one line), its size in bytes, and their values packed to match. */
export interface InputLayout {
  readonly struct: string;
  readonly size: number;
  readonly pack: (inputs: ShaderInputs | undefined) => Float32Array<ArrayBuffer>;
}

const TYPES = ["f32", "vec2f", "vec3f", "vec4f"] as const;
const ALIGN = [4, 8, 16, 16] as const;

/** The storage-buffer layout of `inputs`: names in key order, `f32` for a number, `vec2f`–`vec4f` for 2–4 numbers. */
export function inputLayout(inputs: ShaderInputs | undefined): InputLayout {
  const entries = Object.entries(inputs ?? {});
  if (entries.length === 0) return { struct: "struct Inputs { cl_pad: f32 }", size: 4, pack: () => new Float32Array(1) };
  let end = 0;
  let widest = 4;
  const fields: { name: string; offset: number; n: number }[] = [];
  for (const [name, v] of entries) {
    const n = typeof v === "number" ? 1 : v.length;
    const align = ALIGN[n - 1] ?? 16;
    const offset = Math.ceil(end / align) * align;
    fields.push({ name, offset, n });
    end = offset + 4 * n;
    widest = Math.max(widest, align);
  }
  const size = Math.ceil(end / widest) * widest;
  const struct = `struct Inputs { ${fields.map((f) => `${f.name}: ${TYPES[f.n - 1] ?? "f32"}`).join(", ")} }`;
  const pack = (values: ShaderInputs | undefined): Float32Array<ArrayBuffer> => {
    const out = new Float32Array(size / 4);
    for (const f of fields) {
      const v = values?.[f.name] ?? 0;
      out.set(typeof v === "number" ? [v] : v, f.offset / 4);
    }
    return out;
  };
  return { struct, size, pack };
}

const KEYWORDS = new Set(["alias", "break", "case", "const", "const_assert", "continue", "continuing", "default", "diagnostic", "discard", "else", "enable", "false", "fn", "for", "if", "let", "loop", "override", "requires", "return", "struct", "switch", "true", "var", "while"]);

function shaderError(detail: string): SketchUsageError {
  return new SketchUsageError({ detail: `effects.shader${detail}` });
}

/** One input value: a finite number, or 2–4 of them. */
function checkInput(name: string, value: unknown): void {
  const where = `.inputs.${name}`;
  if (!/^[A-Z_a-z]\w*$/.test(name) || name === "_" || name.startsWith("__") || name.startsWith("cl_") || KEYWORDS.has(name)) throw shaderError(`.inputs: "${name}" is not a usable WGSL name (letters, digits and _, not a keyword, not starting with cl_ or __)`);
  // Finite as an f32, too: 1e40 would reach the shader as infinity. Every index is read, so an array hole fails.
  const fits = (n: unknown): boolean => typeof n === "number" && Number.isFinite(Math.fround(n));
  if (fits(value)) return;
  const ok = Array.isArray(value) && value.length >= 2 && value.length <= 4 && Array.from({ length: value.length }, (_, k): unknown => value[k]).every(fits);
  if (!ok) throw shaderError(`${where} must be a finite number or 2–4 of them (a colour as [r, g, b]), got ${JSON.stringify(value)}`);
}

/** `effects.shader`, checked at the call: `code` (see `checkShaderCode`) and at most 16 `inputs`. */
export function checkShaderEffect(shader: unknown): void {
  if (typeof shader !== "object" || shader === null) throw shaderError(" must be { code, inputs? }");
  for (const key of Object.keys(shader)) if (key !== "code" && key !== "inputs") throw shaderError(`: no "${key}" (code, inputs)`);
  const code: unknown = Reflect.get(shader, "code");
  if (typeof code !== "string") throw shaderError(".code must be WGSL text defining `fn shade(px: Pixel) -> vec3f`");
  checkShaderCode(code);
  const inputs: unknown = Reflect.get(shader, "inputs");
  if (inputs === undefined) return;
  if (typeof inputs !== "object" || inputs === null || Array.isArray(inputs)) throw shaderError(".inputs must be an object of named numbers");
  const entries = Object.entries(inputs);
  if (entries.length > MAX_SHADER_INPUTS) throw shaderError(`.inputs has ${entries.length} values; the most is ${MAX_SHADER_INPUTS} (pack related numbers as vec4 arrays)`);
  for (const [name, value] of entries) checkInput(name, value);
}
