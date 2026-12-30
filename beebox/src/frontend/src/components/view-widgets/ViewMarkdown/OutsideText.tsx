/**
 * How a view shows Markdown it did not say is trusted: words from a web page, a
 * message, or anyone outside the box (plan:app-cards, Track 5). The text can be
 * read and its web links followed. It cannot name a card, run a box tag, or load
 * a picture, which would tell the sender that the text was opened.
 */

import { createContext, useContext, type ComponentType, type ReactNode } from "react";
import { neutralizeIngestedMarkdown } from "@shared/markdoc-config/ingest";
import { Markdown } from "../../Markdown/body";

/**
 * Where a link from outside may go: the web or mail. An address on this box's own
 * site opens a card or acts in the app, so it is neither. The anchor uses the
 * `href` answered here: a browser reads `https:/x` against the page, not as a site.
 */
function outsideDestination(href: string | undefined): { kind: "web" | "mail"; href: string } | null {
  const url = href === undefined ? null : URL.parse(href);
  if (url === null) return null;
  if (url.protocol === "mailto:") return { kind: "mail", href: url.href };
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  return typeof window !== "undefined" && url.host === window.location.host ? null : { kind: "web", href: url.href };
}

/** True inside a link, where a picture shows as words: a link cannot hold another. */
const InsideLink = createContext(false);

/** A web or mail link; any other destination leaves only the words. The title is the real destination, since the words are the sender's. */
function OutsideLink({ href, children }: { href?: string; children?: ReactNode }): ReactNode {
  const words = <InsideLink.Provider value>{children}</InsideLink.Provider>;
  const destination = outsideDestination(href);
  if (destination?.kind === "web") {
    return <a className="bbx-theme-link" href={destination.href} title={destination.href} target="_blank" rel="noopener noreferrer">{words}</a>;
  }
  if (destination?.kind === "mail") return <a className="bbx-theme-link" href={destination.href} title={destination.href}>{words}</a>;
  return children;
}

/** A picture on the web as a link to it; any other picture as its description. */
function OutsideImage({ src, alt }: { src?: string; alt?: string }): ReactNode {
  const insideLink = useContext(InsideLink);
  const words = alt === undefined || alt === "" ? "Picture" : alt;
  return insideLink ? words : <OutsideLink {...(src === undefined ? {} : { href: src })}>{words}</OutsideLink>;
}

// eslint-disable-next-line no-restricted-syntax -- widen specifically-typed components to the shared override-map type; Markdoc only calls them with the props declared for the `link` and `image` nodes
const COMPONENTS = { Link: OutsideLink, Img: OutsideImage } as unknown as Record<string, ComponentType<Record<string, unknown>>>;

/** No link here opens a card, so nothing asks to navigate. */
function ignoreNavigation(): void {}

export function OutsideText({ children }: { children: string }) {
  return <Markdown prose="block" textOnly onNavigate={ignoreNavigation} components={COMPONENTS}>{neutralizeIngestedMarkdown(children)}</Markdown>;
}
