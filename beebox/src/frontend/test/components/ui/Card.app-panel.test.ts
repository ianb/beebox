// A Card that paints its own light background declares its own material, so
// content inside it does not read a dark card theme's light ink.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "tap";
import { Card, type CardProps } from "../../../src/components/ui/Card";

function isAppPanel(props: Omit<CardProps, "children">): boolean {
  return /class="bbx-app-panel /.test(renderToStaticMarkup(createElement(Card, { ...props, padding: "none", children: "x" })));
}

void test("a painted Card is an app panel; one on the card's material is not", (t) => {
  t.check({
    white: isAppPanel({}),
    warm: isAppPanel({ background: "warm" }),
    info: isAppPanel({ background: "info" }),
    transparent: isAppPanel({ background: "transparent" }),
    material: isAppPanel({ material: true }),
  }, { white: true, warm: true, info: true, transparent: false, material: false });
  t.end();
});
