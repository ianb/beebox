/**
 * How a view shows Markdown it did not say is trusted: words from a web page, a
 * message, or anyone outside the box (plan:app-cards, Track 5). The text can be
 * read and its web links followed. It cannot name a card, run a box tag, or load
 * a picture, which would tell the sender that the text was opened.
 */

import { createContext, useContext, type ComponentType, type ReactNode } from "react";
import { neutralizeIngestedMarkdown } from "@shared/markdoc-config/ingest";
import { Markdown } from "../../Markdown/body";

const WEB_LINK = /^https?:\/\//i;
const MAIL_LINK = /^mailto:/i;

/** True inside a link, where a picture shows as words: a link cannot hold another. */
const InsideLink = createContext(false);

/** A web or mail link; any other destination leaves only the words. The title is the real destination, since the words are the sender's. */
function OutsideLink({ href, children }: { href?: string; children?: ReactNode }): ReactNode {
  const words = <InsideLink.Provider value>{children}</InsideLink.Provider>;
  if (href !== undefined && WEB_LINK.test(href)) {
    return <a className="bbx-theme-link" href={href} title={href} target="_blank" rel="noopener noreferrer">{words}</a>;
  }
  if (href !== undefined && MAIL_LINK.test(href)) return <a className="bbx-theme-link" href={href} title={href}>{words}</a>;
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
