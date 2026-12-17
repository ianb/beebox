/**
 * SourceCardView: the page of a source card (`schemas/source/`). The card's
 * own text leads (what the source is for), then the state the server read
 * from the source's store: status, last read or what is wrong, each part,
 * record counts, the schedules that read it and the latest runs. A login failure links to the box browser,
 * where the person logs in.
 */

import { useParams } from "@tanstack/react-router";
import { withBase } from "../../api";
import type { RendererProps } from "../../file-type-registry";
import { countsLine, readerLines, runRows, sourceNameOf, stateLine, statusLine, targetLines, type SourceSummaryData } from "../../lib/source-card-text";
import { useBoxNow } from "../../lib/box-clock";
import { trpc } from "../../lib/trpc/client";
import { MarkdownCardView } from "../MarkdownCardView/view";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { ErrorText } from "../ui/ErrorText";
import { ExternalLink } from "../ui/ExternalLink";
import { Heading } from "../ui/Heading";
import { List } from "../ui/List";
import { Stack } from "../ui/Stack";
import { StatusMessage } from "../ui/StatusMessage";
import { Table, Td, Th } from "../ui/Table";
import { Text } from "../ui/Text";

function RunsTable({ runs, now }: { runs: SourceSummaryData["runs"]; now: number }) {
  if (runs.length === 0) return <StatusMessage variant="inline">Not run yet</StatusMessage>;
  return <Table caption="Latest runs" captionHidden className="text-sm">
    <thead>
      <tr>
        <Th scope="col">When</Th>
        <Th scope="col">Result</Th>
        <Th scope="col" numeric>Read</Th>
        <Th scope="col" numeric>Added</Th>
        <Th scope="col" numeric>Changed</Th>
        <Th scope="col" numeric>Left</Th>
        <Th scope="col">Warnings</Th>
      </tr>
    </thead>
    <tbody>
      {runRows(runs, now).map((row) => <tr key={row.key}>
        <Td>{row.when}</Td>
        <Td>{row.outcome}</Td>
        <Td numeric>{row.read}</Td>
        <Td numeric>{row.added}</Td>
        <Td numeric>{row.changed}</Td>
        <Td numeric>{row.left}</Td>
        <Td>{row.warnings}</Td>
      </tr>)}
    </tbody>
  </Table>;
}

function SourceState({ summary, now }: { summary: SourceSummaryData; now: number }) {
  const { boxSlug } = useParams({ strict: false });
  const targets = targetLines(summary, now);
  const failing = summary.failing !== undefined || summary.latest !== undefined && summary.latest !== "ok";
  return <Stack gap="md">
    <Stack gap="xs">
      <Text weight="medium">{statusLine(summary)}</Text>
      <Text tone={failing ? "danger" : "default"}>{stateLine(summary, now)}</Text>
      {summary.failing?.kind === "auth-required" && boxSlug !== undefined
        ? <ExternalLink id="bbx-source-log-in" href={withBase(`/${boxSlug}/browser/`)}>Log in with the box browser</ExternalLink>
        : null}
      <Text tone="muted" size="sm">Recipe: {summary.recipe}{summary.session === undefined ? "" : `. Login: ${summary.session}`}</Text>
    </Stack>
    {targets.length === 0 ? null : <Stack gap="xs" as="section">
      <Heading level={3}>Parts</Heading>
      <List gap="xs">
        {targets.map((target) => <li key={target.name}><Text tone={target.failing ? "danger" : "default"}>{target.name}: {target.text}</Text></li>)}
      </List>
    </Stack>}
    <Text>{countsLine(summary.counts)}</Text>
    <Stack gap="xs" as="section">
      <Heading level={3}>Read by</Heading>
      {summary.readers.length === 0
        ? <Text tone="muted">No schedule. A view or a trick may read it.</Text>
        : <List gap="xs">
          {readerLines(summary.readers, now).map((reader) => <li key={reader.key}><Text tone={reader.held ? "danger" : "default"}>{reader.text}</Text></li>)}
        </List>}
    </Stack>
    <Stack gap="xs" as="section">
      <Heading level={3}>Latest runs</Heading>
      <RunsTable runs={summary.runs} now={now} />
    </Stack>
  </Stack>;
}

function SourceStateLoader({ name }: { name: string }) {
  const query = trpc.source.summary.useQuery({ name });
  const now = useBoxNow(60_000);
  if (query.error) {
    return <div role="alert"><Stack gap="xs"><ErrorText>{query.error.message}</ErrorText><Button id="bbx-source-retry" intent="secondary" onClick={() => void query.refetch()}>Retry</Button></Stack></div>;
  }
  // A zero clock is the first frame, before the time is known.
  if (query.data === undefined || now === 0) return <StatusMessage busy>Loading source…</StatusMessage>;
  return <Card><SourceState summary={query.data} now={now} /></Card>;
}

export function SourceCardView(props: RendererProps) {
  const name = sourceNameOf(props.data.path);
  return <Stack gap="md">
    <MarkdownCardView {...props} />
    {name === null ? <ErrorText>This card is not named like a source.</ErrorText> : <SourceStateLoader name={name} />}
  </Stack>;
}
