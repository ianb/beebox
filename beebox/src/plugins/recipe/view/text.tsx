/**
 * Text with its fractions drawn large enough to read across a counter: a
 * raised numerator, a slash and a denominator, each near full size, where the
 * font's own ⅓ and ¼ are too small.
 */
import { Children, cloneElement, isValidElement, type ReactNode } from "react";
import { measure, plainAmounts, restatesAmount, spellFractions } from "../quantity.js";

/** A cook's fraction, not a date or a path. */
const FRACTION = /(?<![\d/])(\d{1,2}\/(?:2|3|4|5|6|8|16))(?![\d/])/;

export function FractionText({ text }: { text: string }) {
  const parts = spellFractions(text).split(FRACTION);
  return parts.map((part, i) => {
    // Splitting on one group puts each fraction at an odd index.
    if (i % 2 === 0) return part;
    const [top, bottom] = part.split("/");
    return (
      <span key={i} className="bbx-recipe-frac">
        <span aria-hidden="true"><span className="bbx-recipe-num">{top}</span>⁄<span className="bbx-recipe-den">{bottom}</span></span>
        <span className="sr-only">{part}</span>
      </span>
    );
  });
}

/** `children` with every fraction in their text drawn large. */
export function legible(children: ReactNode): ReactNode {
  return Children.map(children, (child) => {
    if (typeof child === "string") return <FractionText text={child} />;
    if (!isValidElement<{ children?: ReactNode }>(child) || child.props.children === undefined) return child;
    return cloneElement(child, undefined, legible(child.props.children));
  });
}

/** The words in `children`, with those `legible` has drawn already. */
export function wordsOf(children: ReactNode): string {
  return Children.toArray(children).map((child) => {
    if (typeof child === "string") return child;
    if (isValidElement<{ text: string }>(child) && child.type === FractionText) return child.props.text;
    return isValidElement<{ children?: ReactNode }>(child) ? wordsOf(child.props.children) : "";
  }).join("");
}

function NotScaled() {
  return <span className="bbx-recipe-aside"> (not scaled)</span>;
}

/** Follows an ingredient's text when that repeats the amount in words. */
export function RestatedNote({ text, scale }: { text: string; scale: number }) {
  return scale !== 1 && restatesAmount(text) ? <NotScaled /> : null;
}

/** An amount at `scale`, saying when it is rounded or could not be scaled. */
export function Amount({ amount, unit, scale, isLoose }: { amount: string; unit: string; scale: number; isLoose: boolean }) {
  if (amount === "") return null;
  const { text, exact, unscaled } = measure({ amount, unit, scale, isLoose });
  return (
    <span className="bbx-recipe-amount" title={exact === null ? undefined : `exactly ${exact}`}>
      {exact === null ? null : "≈"}<FractionText text={text} />
      {exact === null || isLoose ? null : <span className="bbx-recipe-aside"> ({exact})</span>}
      {unscaled ? <NotScaled /> : null}
    </span>
  );
}

/** Words that may hold an amount of their own, marked when the recipe is scaled and they are not. */
export function PlainText({ text, scale }: { text: string; scale: number }) {
  return (
    <>
      <FractionText text={text} />
      {scale !== 1 && plainAmounts(text).length > 0 ? <NotScaled /> : null}
    </>
  );
}

