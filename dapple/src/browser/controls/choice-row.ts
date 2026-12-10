// A select param drawn as a row of toggle buttons: one per option, native
// radios underneath, so arrow keys and screen readers treat it as one choice.
// The panel gives the row a caption; over the canvas (`v.control`) the row
// fills the sketch's box, each button at its text's width plus an equal share
// of the rest (the headless stand-in in scene/recorder/controls.ts matches).
import type { ControlModel } from "../controls-model.js";

type SelectModel = Extract<ControlModel, { kind: "select" }>;

interface Deps {
  model: SelectModel;
  onParam: (name: string, value: string) => void;
  prefix: string;
}

let choiceGroups = 0;

function nextName(prefix: string): string {
  choiceGroups += 1;
  return `${prefix}choice-${choiceGroups}`;
}

/** The buttons, as a span of labels each holding a radio and its option's text. */
function choiceButtons(deps: Deps & { name: string }): { element: HTMLElement; radios: HTMLInputElement[] } {
  const { model, prefix } = deps;
  const element = document.createElement("span");
  element.className = `${prefix}choices`;
  const radios = model.options.map((option) => {
    const label = document.createElement("label");
    label.className = `${prefix}choice`;
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = deps.name;
    radio.value = option;
    radio.checked = option === model.value;
    radio.addEventListener("change", () => {
      if (radio.checked) deps.onParam(model.name, option);
    });
    const text = document.createElement("span");
    text.textContent = option;
    label.append(radio, text);
    element.append(label);
    return radio;
  });
  return { element, radios };
}

/** The panel's row: the param's caption, then its buttons (wrapping when long), then any hint. */
export function choiceRow(deps: Deps): HTMLElement {
  const { model, prefix } = deps;
  const group = document.createElement("div");
  group.className = `${prefix}param-row`;
  group.setAttribute("role", "radiogroup");
  const caption = document.createElement("span");
  caption.className = `${prefix}param-name`;
  caption.textContent = model.label;
  caption.id = nextName(prefix);
  group.setAttribute("aria-labelledby", caption.id);
  group.append(caption, choiceButtons({ ...deps, name: caption.id }).element);
  if (model.hint !== undefined) {
    const hint = document.createElement("span");
    hint.className = `${prefix}param-hint`;
    hint.textContent = model.hint;
    group.append(hint);
  }
  return group;
}

/** The bare buttons for a box over the canvas, and how to show a new value in them. */
export function bareChoices(deps: Deps): { element: HTMLElement; show: (model: ControlModel) => void } {
  const { element, radios } = choiceButtons({ ...deps, name: nextName(deps.prefix) });
  element.setAttribute("role", "radiogroup");
  const show = (model: ControlModel): void => {
    if (model.kind !== "select") return;
    for (const radio of radios) radio.checked = radio.value === model.value;
  };
  return { element, show };
}
