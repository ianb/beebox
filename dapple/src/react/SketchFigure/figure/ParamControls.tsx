// The generated control panel as React: the same declaration → control mapping
// the browser DOM panel uses (controlModels, shared), rendered as plain HTML
// inputs. A widget edit calls `onParam`/`onPress` — the runtime's dispatch
// path — so widgets never touch model state. Display values come from `values`
// (the controlled/uncontrolled resolution is the caller's job), so this
// component is fully presentational: no runtime reference, no effects.
import { useId, useState } from "react";
import type { JSX } from "react";
import type { ParamsDecl, ParamValues } from "../../../core/tea.js";
import type { ControlModel } from "../../../browser/controls-model.js";
import { controlModels, parseField } from "../../../browser/controls-model.js";

export interface ParamControlsProps {
  decl: ParamsDecl;
  values: ParamValues<ParamsDecl>;
  onParam: (name: string, value: number | boolean | string) => void;
  onPress: (name: string) => void;
  /** Every input disabled (the figure's runtime is not ready yet). */
  disabled?: boolean;
  /** Params whose inputs sit over the canvas instead (`d.control`): left out of the panel. */
  exclude?: ReadonlySet<string>;
}

/** A typed number field: keeps what the person typed, sends each valid entry, marks an invalid one. */
function FieldRow(props: { model: Extract<ControlModel, { kind: "number" }>; onParam: ParamControlsProps["onParam"]; disabled: boolean }): JSX.Element {
  const { model } = props;
  const [text, setText] = useState(String(model.value));
  const valid = parseField(text, model) !== undefined;
  return (
    <label className="dapple-param-row">
      <span className="dapple-param-name">{model.label}</span>
      <input
        type="number"
        className="dapple-field"
        disabled={props.disabled}
        min={model.min}
        max={model.max}
        step={model.step}
        value={text}
        aria-invalid={!valid}
        onChange={(e) => {
          setText(e.target.value);
          const next = parseField(e.target.value, model);
          if (next !== undefined) props.onParam(model.name, next);
        }}
      />
      <Hint hint={model.hint} />
    </label>
  );
}

/**
 * A text box: keeps what the person typed as its own draft and sends every
 * edit. The runtime echoes values back a frame later, so showing `model.value`
 * would undo keystrokes typed in between. A value that is not one of those
 * echoes came from elsewhere (a controlling host) and replaces the draft.
 */
function TextRow(props: { model: Extract<ControlModel, { kind: "text" }>; onParam: ParamControlsProps["onParam"]; disabled: boolean }): JSX.Element {
  const { model } = props;
  const [draft, setDraft] = useState(model.value);
  const [seen, setSeen] = useState(model.value);
  const [sent, setSent] = useState<readonly string[]>([]);
  if (model.value !== seen) {
    setSeen(model.value);
    const echo = sent.indexOf(model.value);
    setSent(echo === -1 ? [] : sent.slice(echo + 1));
    if (echo === -1) setDraft(model.value);
  }
  const onChange = (value: string): void => {
    setDraft(value);
    setSent((before) => [...before, value]);
    props.onParam(model.name, value);
  };
  const listId = useId();
  const suggests = model.suggestions.length > 0 && !model.multiline;
  const shared = { className: "dapple-text", value: draft, placeholder: model.placeholder, maxLength: model.maxLength, spellCheck: false, disabled: props.disabled };
  return (
    <label className="dapple-param-row">
      <span className="dapple-param-name">{model.label}</span>
      {model.multiline ? <textarea {...shared} onChange={(e) => onChange(e.target.value)} /> : <input type="text" {...shared} list={suggests ? listId : undefined} onChange={(e) => onChange(e.target.value)} />}
      {suggests ? (
        <datalist id={listId}>
          {model.suggestions.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </datalist>
      ) : null}
      <Hint hint={model.hint} />
    </label>
  );
}

function Hint(props: { hint: string | undefined }): JSX.Element | null {
  return props.hint === undefined ? null : <span className="dapple-param-hint">{props.hint}</span>;
}

function NumberRow(props: { model: Extract<ControlModel, { kind: "number" }>; onParam: ParamControlsProps["onParam"]; disabled: boolean }): JSX.Element {
  const { model } = props;
  if (model.control === "field") return <FieldRow model={model} onParam={props.onParam} disabled={props.disabled} />;
  return (
    <label className="dapple-param-row">
      <span className="dapple-param-name">{model.label}</span>
      <span className="dapple-range-holder">
        <input
          type="range"
          disabled={props.disabled}
          min={model.min}
          max={model.max}
          step={model.step}
          value={model.value}
          onChange={(e) => props.onParam(model.name, Number(e.target.value))}
        />
        <span className="dapple-param-value">{model.value}</span>
      </span>
      <Hint hint={model.hint} />
    </label>
  );
}

function BooleanRow(props: { model: Extract<ControlModel, { kind: "boolean" }>; onParam: ParamControlsProps["onParam"]; disabled: boolean }): JSX.Element {
  const { model } = props;
  return (
    <label className="dapple-param-row">
      <span className="dapple-param-name">{model.label}</span>
      <input type="checkbox" disabled={props.disabled} checked={model.value} onChange={(e) => props.onParam(model.name, e.target.checked)} />
      <Hint hint={model.hint} />
    </label>
  );
}

/** One toggle button per option (native radios: arrow keys and screen readers see one choice). */
function SelectRow(props: { model: Extract<ControlModel, { kind: "select" }>; onParam: ParamControlsProps["onParam"]; disabled: boolean }): JSX.Element {
  const { model } = props;
  const id = useId();
  return (
    <div className="dapple-param-row" role="radiogroup" aria-labelledby={id}>
      <span className="dapple-param-name" id={id}>
        {model.label}
      </span>
      <span className="dapple-choices">
        {model.options.map((option) => (
          <label key={option} className="dapple-choice">
            <input type="radio" name={id} value={option} disabled={props.disabled} checked={model.value === option} onChange={() => props.onParam(model.name, option)} />
            {option}
          </label>
        ))}
      </span>
      <Hint hint={model.hint} />
    </div>
  );
}

type ButtonModel = Extract<ControlModel, { kind: "button" }>;

/** Neighboring buttons as one wrapping row of buttons at their natural width (not in the label column). */
function ButtonRow(props: { models: readonly ButtonModel[]; onPress: ParamControlsProps["onPress"]; disabled: boolean }): JSX.Element {
  return (
    <div className="dapple-button-row">
      {props.models.map((model) => (
        <button key={model.name} type="button" className="dapple-param-button" disabled={props.disabled} title={model.hint} onClick={() => props.onPress(model.name)}>
          {model.label}
        </button>
      ))}
    </div>
  );
}

/** The models in order, with each run of neighboring buttons gathered into one group. */
function groupButtons(models: readonly ControlModel[]): (Exclude<ControlModel, ButtonModel> | ButtonModel[])[] {
  const out: (Exclude<ControlModel, ButtonModel> | ButtonModel[])[] = [];
  for (const model of models) {
    if (model.kind !== "button") out.push(model);
    else {
      const last = out.at(-1);
      if (Array.isArray(last)) last.push(model);
      else out.push([model]);
    }
  }
  return out;
}

function ControlRow(props: { model: Exclude<ControlModel, ButtonModel>; onParam: ParamControlsProps["onParam"]; disabled: boolean }): JSX.Element {
  const { model } = props;
  switch (model.kind) {
    case "number":
      return <NumberRow model={model} onParam={props.onParam} disabled={props.disabled} />;
    case "boolean":
      return <BooleanRow model={model} onParam={props.onParam} disabled={props.disabled} />;
    case "select":
      return <SelectRow model={model} onParam={props.onParam} disabled={props.disabled} />;
    case "text":
      return <TextRow model={model} onParam={props.onParam} disabled={props.disabled} />;
  }
}

/** The panel of param widgets for a figure declaration — presentational only. */
export function ParamControls(props: ParamControlsProps): JSX.Element {
  const models = controlModels({ decl: props.decl, values: props.values }).filter((model) => props.decl[model.name]?.panel !== false && props.exclude?.has(model.name) !== true);
  if (models.length === 0) {
    if (Object.keys(props.decl).length > 0) return <div className="dapple-params" />;
    return <p className="dapple-muted">This figure declares no params.</p>;
  }
  return (
    <div className="dapple-params">
      {groupButtons(models).map((item) =>
        Array.isArray(item) ? (
          <ButtonRow key={`buttons-${item[0]?.name ?? ""}`} models={item} onPress={props.onPress} disabled={props.disabled ?? false} />
        ) : (
          <ControlRow key={item.name} model={item} onParam={props.onParam} disabled={props.disabled ?? false} />
        ),
      )}
    </div>
  );
}
