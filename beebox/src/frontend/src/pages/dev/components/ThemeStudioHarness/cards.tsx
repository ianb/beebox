/**
 * The theme studio's card column: companion desks as the workspace draws
 * them (WorkspaceCanvas/view.tsx), each a real tab strip over its card. The
 * reading card is the real Markdown card view on fixed fields and body; the
 * interface card holds app panels in the card material.
 */

import { useState, type ReactNode } from "react";
import { MarkdownCardView } from "../../../../components/MarkdownCardView/view";
import { SidecarTabStrip } from "../../../../components/chat/workspace/SidecarTabStrip/view";
import { workspacePanelId } from "../../../../components/chat/workspace/address";
import type { PanelTab } from "../../../../components/chat/InteractiveChat-controls";
import type { ResolvedCardTheme } from "@shared/card-theme/core";
import { CardThemeSurface } from "../../../../components/themes/ThemedFileCard/CardThemeSurface";
import { SystemThemeSwatches } from "../../../../components/themes/SystemThemePicker";
import { Button } from "../../../../components/ui/Button";
import { Card } from "../../../../components/ui/Card";
import { Heading } from "../../../../components/ui/Heading";
import { Hint } from "../../../../components/ui/Hint";
import { Stack } from "../../../../components/ui/Stack";
import { Text } from "../../../../components/ui/Text";
import { VisuallyHidden } from "../../../../components/ui/VisuallyHidden";
import type { CardIdentity } from "../../../../hooks/useCardIdentities";
import { useCompanionMaterial } from "../../../../hooks/useCompanionMaterial";
import { displayName } from "../../../../lib/display-name";
import { PaneControls } from "../../../../components/chat/workspace/PaneControls";
import { useMobileChatViewport } from "../../../../components/chat/everywhere/use-mobile-card-navigation";
import { Pre } from "../../../../components/ui/Pre";
import { Image } from "../../../../components/ui/Image/view";
import { Row } from "../../../../components/ui/Row";
import { CaptionedFigure } from "../../../../components/FigureView/FigureLayout";
import { MaterialContext } from "../../../../components/ui/material";
import { CheckboxField, SelectField } from "../../../../components/ui/fields/field";
import { StudioFigure } from "./figure";
import { StatusMessage } from "../../../../components/ui/StatusMessage";
import { ErrorText } from "../../../../components/ui/ErrorText";
import { InlineAction } from "../../../../components/ui/InlineAction";
import { Table, Td, Th } from "../../../../components/ui/Table";
import { Badge, type BadgeTone } from "../../../../components/ui/Badge";
import { WorkspaceUpdating } from "../../../../components/chat/WorkspaceUpdating";
import { QUESTION_PATH, QuestionCard } from "./question";
import { CompositionEditorSpecimen, AccordionSpecimens, AppPanelSpecimen, FigureErrorSpecimen, QuoteSpecimens, WorkspaceSpecimens } from "./specimens";

/**
 * Stands in for an embedded figure, which paints its own light panel whatever
 * the card theme; shapes only, since the figure's own text is not themed.
 */
const WIDGET_ART = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 120"><rect width="320" height="120" fill="#fafafa"/><rect x="16" y="14" width="288" height="6" rx="3" fill="#ddd"/><rect x="16" y="14" width="90" height="6" rx="3" fill="#8ab4f8"/><circle cx="106" cy="17" r="7" fill="#8ab4f8"/>${[0, 1, 2, 3, 4].map((i) => `<circle cx="${60 + i * 50}" cy="${80 - (i % 2) * 14}" r="11" fill="${i % 2 === 0 ? "#7cbf72" : "#d9534f"}"/>`).join("")}</svg>`,
)}`;

function noop() { /* The specimen never opens, pins or closes a card. */ }

const SAMPLE = `A small collection of ideas for a neighborhood seed exchange. **Bring something simple**, and leave room for surprises.

## Before Saturday
- Choose three seed varieties
- Label each envelope clearly
- Save a few extras for visitors

> Small beginnings deserve a little space to grow.

Lee said {% quote from="Lee" %}bring \`tape\` and a pen{% /quote %} twice.

{% quote from="Dana" treatment="layered" %}
Context: notes from the planning call. **Dana** asked for *shorter* labels.

### Aug 1
- **Dana:** Can we open at ten?
- **Lee:** Yes, and bring \`tape\`.
{% /quote %}

## On the day

> **Reminder:** the hall closes at noon.
>
> - Sweep the tables
> - Return the keys

| Variety | Packets |
| --- | ---: |
| [Marigold](#before-saturday) | \`12\` |
| \`Basil\` | [8](#on-the-day) |

\`\`\`text
doors open: 10:00
bring: seeds + curiosity
\`\`\`

## Sources

The hall is free {% source href="https://example.org/hall-hours" retrieved="2026-10-01" %}until noon on Saturdays{% /source %}.

{% source href="https://example.org/seed-saving" %}
Dry seeds for a week before you seal the envelope.
{% /source %}

Last year's list {% source ref="../../../outside-the-box.md" %}ran out by eleven{% /source %}. {% todo %}Order envelopes {% see-also ref="../../../outside-the-box.md" %}the old supplier{% /see-also %}{% /todo %}

This sample includes **bold**, *italic*, ~~retired text~~ and a [sample link](#before-saturday).`;

const READING_PATH = "notes/Seed exchange.doc.card";
const SETTINGS_PATH = "_config/interface/settings.card";
const FILE_PATH = "notes/packing-list.txt";
const BADGE_TONES: BadgeTone[] = ["neutral", "info", "success", "warning", "danger", "accent"];

function tab(path: string, { label, pinned }: { label: string; pinned: boolean }): PanelTab {
  return { target: { path, viewer: null, params: {}, viewState: null }, label, pinned, lastActiveAt: 0 };
}

/**
 * A companion desk: the tab strip and pane controls, then the active file as
 * the desk's direct child. A card is themed (`data-active-card`); any other
 * file sits on a neutral desk.
 */
function CompanionDesk({ id, label, tabs, active, identities, content, children, focused, onFocus }: {
  id: string;
  /** Names the desk, as the workspace names a pane, so each desk's pane controls are its own. */
  label: string;
  tabs: PanelTab[];
  active: string;
  identities: Map<string, CardIdentity>;
  content: "card" | "neutral";
  children: ReactNode;
  focused?: boolean;
  onFocus?: (focused: boolean) => void;
}) {
  const material = useCompanionMaterial(active);
  const mobile = useMobileChatViewport();
  const names = tabs.map(({ target: { path } }) => identities.get(path)?.title ?? displayName(path));
  const index = tabs.findIndex((item) => item.target.path === active);
  const adjacent = tabs.length < 2 ? null : { previous: names.at(index - 1) ?? "", next: names[(index + 1) % names.length] ?? "" };
  return <div ref={material} data-active-card={content === "card" || undefined} data-card-focused={focused || undefined} className="bbx-companion-desk relative flex flex-col min-w-0 min-h-0"
    role="group" aria-label={label}>
    {focused ? <div className="bbx-companion-focus-controls"><PaneControls pane="left" mobile={mobile} focused adjacent={adjacent} onStep={noop} pdfMenu={null} onAction={() => onFocus?.(false)} /></div> : <div className="bbx-companion-tabs flex shrink-0 items-stretch min-w-0">
      <SidecarTabStrip id={id} tabs={tabs} activePath={active} identities={identities} boxSlug={undefined}
        onSelectTab={noop} onCloseTab={noop} onTogglePin={noop} />
      <PaneControls pane="left" mobile={mobile} focused={false} adjacent={null} onStep={noop} pdfMenu={null} onAction={(action) => { if (action === "focusPane") onFocus?.(true); }} />
    </div>}
    <div role="tabpanel" id={workspacePanelId(active)} aria-hidden={false} data-card-content={content} className="bbx-interface-card-desk flex-1 min-h-0">
      <MaterialContext.Provider value={content === "neutral"}>{children}</MaterialContext.Provider>
    </div>
    {content === "card" && active === READING_PATH ? <WorkspaceUpdating editing /> : null}
  </div>;
}

type Theme = ResolvedCardTheme;

function ReadingCard({ theme }: { theme: Theme }) {
  const { name, stock } = theme.choice;
  const [checked, setChecked] = useState(false);
  return <CardThemeSurface theme={theme} title="A little room to grow" detail="Seed exchange · Saturday" symbol={null} boxSlug={undefined} mode="companion"
    properties={<><h2>Properties</h2><p>Fixed sample content for checking the back of a card.</p><dl><dt>Theme</dt><dd>{name} / {stock}</dd><dt>File</dt><dd>{READING_PATH}</dd></dl></>}>
    <MarkdownCardView mode="companion" onNavigate={noop} data={{
      path: READING_PATH, kind: "frontmatter", type: "doc", schema: null, body: SAMPLE,
      frontmatter: { status: "planning", hall: "Grange hall", volunteers: ["Dana", "Lee"], host: { ref: "people/Dana.person.card" } },
    }} />
    <div className="bbx-card-content">
      <StudioFigure />
      <FigureErrorSpecimen />
      <CaptionedFigure caption="Drag the slider to warm the seed tray: germination starts near 20 °C">
        <img src={WIDGET_ART} alt="" className="block w-full" />
      </CaptionedFigure>
      <Row justify="center" className="my-2">
        <Image src={WIDGET_ART} alt="Seed tray sketch" size="chat" caption="An image embed shows its caption beneath" />
      </Row>
      <CardStatusLines />
      <QuoteSpecimens />
      <WorkspaceSpecimens />
      <AccordionSpecimens />
      <AppPanelSpecimen />
      {/* Editing intentionally collapses this card's Contents label, as in production. */}
      <CompositionEditorSpecimen />
    </div>
    <div className="bbx-card-content flex flex-wrap items-center gap-3 mt-3">
      <CheckboxField id="bbx-studio-check" label="Bring spare envelopes" checked={checked} onChange={setChecked} />
      <Button id="bbx-studio-action" size="sm" onClick={noop}>Sample action</Button>
      <Button id="bbx-studio-disabled" size="sm" intent="secondary" disabled>Disabled</Button>
    </div>
  </CardThemeSurface>;
}

/**
 * What a card view shows on its own paper besides its content: a loading
 * line, an error with its retry, and a table's caption and column headers.
 */
function CardStatusLines() {
  return <Stack gap="sm" className="my-3">
    <Row gap="sm" wrap>{BADGE_TONES.map((tone) => <Badge key={tone} tone={tone}>{tone}</Badge>)}
      <Badge tone="neutral" material>On this card</Badge></Row>
    <StatusMessage variant="inline">Loading the seed list…</StatusMessage>
    <Row gap="sm">
      <ErrorText>The seed list could not be loaded.</ErrorText>
      <InlineAction intent="subtle" onClick={noop}>Retry</InlineAction>
      <InlineAction intent="danger" onClick={noop}>Remove it</InlineAction>
      <InlineAction onClick={noop}>Open the list</InlineAction>
    </Row>
    <Table caption="Seeds by table">
      <thead><tr><Th scope="col">Table</Th><Th scope="col" numeric>Packets</Th></tr></thead>
      <tbody><tr><Td>By the door</Td><Td numeric>20</Td></tr></tbody>
    </Table>
  </Stack>;
}

/** Interface cards (Settings) render app panels inside the card material. */
function SettingsCard({ theme }: { theme: Theme }) {
  return <CardThemeSurface theme={theme} title="Settings" detail="Interface card" symbol={null} boxSlug={undefined} mode="companion" properties={null}>
    <div className="bbx-card-content"><SystemThemePanel /></div>
  </CardThemeSurface>;
}

export function SystemThemePanel() {
  return <Card as="section" shadow material aria-label="System theme"><Stack gap="sm">
    <Heading level={2}>System theme</Heading>
    <Hint>Choose the toolbar and workspace surface for this box.</Hint>
    <SystemThemeSwatches busy={false} choice={{ name: "plain", stock: "neutral" }} disabled={false} idPrefix="bbx-studio-system-theme" onSelect={noop} />
    <div className="max-h-24 overflow-hidden" role="group" aria-label="Disabled system theme"><SystemThemeSwatches busy={false} choice={{ name: "plain", stock: "neutral" }} disabled idPrefix="bbx-studio-system-theme-disabled" onSelect={noop} /></div>
    {/* LandmarkSystemThemePicker's shell; its full picker makes a live box query.
        The card back puts it under an "Appearance" h3, so the h4 needs one here. */}
    <VisuallyHidden as="h3">Appearance</VisuallyHidden>
    <section className="bbx-landmark-system-theme" aria-label="Landmark system theme"><h4>System theme</h4>
      <Text as="p" size="xs" tone="muted">Scope: This landmark</Text></section>
    <SelectField id="bbx-studio-select" label="Toolbar size" value="regular" onChange={noop}
      options={[{ value: "compact", label: "Compact" }, { value: "regular", label: "Regular" }, { value: "large", label: "Large" }]} />
    <Text size="xs" tone="muted">This box has its own system theme.</Text>
    <Text size="xs" tone="danger">The last change could not be saved.</Text>
  </Stack></Card>;
}

export function StudioCards({ name, stock, focused, onFocus }: { name: string; stock: string; focused: boolean; onFocus: (focused: boolean) => void }) {
  const theme: Theme = { choice: { name, stock }, origin: { kind: "engine" }, problem: null };
  // Tabs carry the card theme in their identities, as a card's own theme would.
  const identity = (title: string, glyph: string): CardIdentity => ({ title, symbol: { glyph }, type: "doc", cardTheme: { name, stock } });
  const identities = new Map([
    [READING_PATH, identity("Seed exchange", "🌱")],
    ["notes/Welcome table.doc.card", identity("Welcome table", "🪧")],
    [SETTINGS_PATH, identity("Settings", "⚙️")],
    ["notes/Volunteers.doc.card", identity("Volunteers", "🙋")],
    [QUESTION_PATH, identity("Hall opening", "❓")],
  ]);
  return <div className="min-w-0 space-y-4">
    <CompanionDesk focused={focused} onFocus={onFocus} id="bbx-studio-tabs-reading" label="Reading card" active={READING_PATH} identities={identities} content="card"
      tabs={[tab("notes/Welcome table.doc.card", { label: "Welcome table", pinned: true }),
        ...["Map of the hall", "Labels and markers", "Volunteer shifts", "Seed packets"].map((label) => tab(`notes/${label}.doc.card`, { label, pinned: false })),
        tab(READING_PATH, { label: "Seed exchange", pinned: false }),
        ...["Door checklist", "Opening notes", "Visitors", "After the event"].map((label) => tab(`notes/${label}.doc.card`, { label, pinned: false }))]}>
      <ReadingCard theme={theme} />
    </CompanionDesk>
    {focused ? null : <>
    <CompanionDesk id="bbx-studio-tabs-settings" label="Settings card" active={SETTINGS_PATH} identities={identities} content="card"
      tabs={[tab(SETTINGS_PATH, { label: "Settings", pinned: false }), tab("notes/Volunteers.doc.card", { label: "Volunteers", pinned: false })]}>
      <SettingsCard theme={theme} />
    </CompanionDesk>
    <CompanionDesk id="bbx-studio-tabs-question" label="Question card" active={QUESTION_PATH} identities={identities} content="card"
      tabs={[tab(QUESTION_PATH, { label: "Hall opening", pinned: false })]}>
      <QuestionCard theme={theme} />
    </CompanionDesk>
    <CompanionDesk id="bbx-studio-tabs-file" label="Plain file" active={FILE_PATH} identities={identities} content="neutral"
      tabs={[tab(FILE_PATH, { label: "packing-list.txt", pinned: false })]}>
      <Pre className="m-4">{"envelopes  40\nlabels     2 sheets\ntape       1 roll\npens       6"}</Pre>
    </CompanionDesk>
    </>}
  </div>;
}
