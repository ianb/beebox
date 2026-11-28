/**
 * Gfolder renderer — what the box actually holds for a mirrored Drive folder.
 *
 * The card IS the mount and its directory IS the membership, so this view is
 * the directory listing (`DirectoryListing`, the same component and the same
 * `status.browse` query the plain directory view uses) plus one column saying
 * what each child is to Drive: synced, conflicted, a pointer, a nested mount,
 * or nothing to do with Drive.
 *
 * Deliberately **no remote listing** (plan Track 4): everything here is box
 * state. A child reads "synced" because its own card says so, not because
 * Drive was asked. "Sync now" is how the boxholder reconciles the two, and it
 * reports what the pass did — created/updated paths, notes, failures —
 * because a button that goes quiet is indistinguishable from one that worked
 * (principle 13).
 */

import { useParams } from "@tanstack/react-router";
import { isRecord } from "@shared/is-record";
import { trpc } from "../lib/trpc/client";
import { Badge } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { ExternalLink } from "../components/ui/ExternalLink";
import { FriendlyDate } from "../components/ui/FriendlyDate";
import { Row } from "../components/ui/Row";
import { Stack } from "../components/ui/Stack";
import { Text } from "../components/ui/Text";
import { ErrorText } from "../components/ui/ErrorText";
import { Hint } from "../components/ui/Hint";
import { Heading } from "../components/ui/Heading";
import { DRIVE_CHILD_BADGES, driveChildState } from "../lib/drive-card-display";
import { DirectoryListing, useDirectoryListing, type BrowseCardEntry } from "../directory-listing";
import type { RendererEntry, RendererProps } from "../file-type-registry";
import { parentDir } from "../lib/parent-dir";
import { StatusMessage } from "../components/ui/StatusMessage";

/** The frontmatter field, when it is a non-empty string. */
function field(fm: Record<string, unknown>, key: string): string | null {
  const value = fm[key];
  return typeof value === "string" && value !== "" ? value : null;
}

/** A frontmatter count, when it is a positive whole number. */
function count(fm: Record<string, unknown>, key: string): number {
  const value = fm[key];
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : 0;
}

/**
 * Children the last pass could not account for — still on disk, no longer
 * covered by the mirror. Quiet when there are none.
 */
function problemSummary(frontmatter: Record<string, unknown>): string | null {
  const parts: string[] = [];
  const notInFolder = count(frontmatter, "not-in-folder");
  const unknown = count(frontmatter, "unknown");
  if (notInFolder > 0) parts.push(`${String(notInFolder)} not in folder`);
  if (unknown > 0) parts.push(`${String(unknown)} unknown`);
  return parts.length === 0 ? null : parts.join(", ");
}

/** The Drive state column for one child of the mirrored directory. */
function ChildState({ card }: { card: BrowseCardEntry }) {
  const badge = DRIVE_CHILD_BADGES[driveChildState(card)];
  // A sync problem's own sentence says what to do; the generic one does not.
  const title = card.syncProblem ?? badge.title;
  return <Badge size="sm" tone={badge.tone} title={title}>{badge.label}</Badge>;
}

type LastSync =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "known"; at: string | null };

/**
 * When the last mirror pass over this mount ran. The card holds no time (a
 * time on the card made every pass a commit); Drive state does, and the mount
 * list carries it.
 */
function useLastSync(cardPath: string): LastSync {
  const mounts = trpc.drive.mounts.useQuery();
  if (mounts.error !== null) return { kind: "unavailable" };
  if (mounts.data === undefined) return { kind: "loading" };
  // A card missing from the list is one the mirror does not run (two cards
  // claiming one Drive folder are both left out), so its time is not known.
  const mount = mounts.data.mounts.find((entry) => entry.cardPath === cardPath);
  return mount === undefined ? { kind: "unavailable" } : { kind: "known", at: mount.lastSync };
}

/** Name, Drive link, and the outcome of the last mirror pass. */
function MountHeader({ path, frontmatter }: { path: string; frontmatter: Record<string, unknown> }) {
  const drive = isRecord(frontmatter["drive"]) ? frontmatter["drive"] : {};
  const name = field(frontmatter, "title");
  const link = field(drive, "link");
  const syncState = useLastSync(path);
  // Neither badge until the time is known: "never synced" while loading would be false.
  const lastSync = syncState.kind === "known" ? syncState.at : undefined;
  const error = field(frontmatter, "error");
  const driveId = field(drive, "id");

  return (
    <Stack gap="xs">
      <Row gap="sm" align="center" wrap>
        <Heading level={2}>{name ?? "Drive folder"}</Heading>
        {error !== null ? <Badge tone="danger">error</Badge> : null}
        {error === null && typeof lastSync === "string" ? <Badge tone="success">mirrored</Badge> : null}
        {error === null && lastSync === null ? <Badge tone="neutral">never synced</Badge> : null}
        {link === null ? null : (
          <ExternalLink href={link} id="bbx-gfolder-open-in-drive">Open in Drive</ExternalLink>
        )}
      </Row>
      <Hint>
        mirrors into {parentDir(path) === "" ? "the box root" : parentDir(path)}
        {problemSummary(frontmatter) === null ? null : <>{" · "}{problemSummary(frontmatter)}</>}
        {typeof lastSync === "string" ? <>{" · last sync "}<FriendlyDate iso={lastSync} /></> : null}
        {syncState.kind === "unavailable" ? " · sync status unavailable" : null}
        {driveId === null ? null : <>{" · "}<Text size="xs" mono tone="muted">{driveId}</Text></>}
      </Hint>
      {error === null ? null : <ErrorText>{error}</ErrorText>}
    </Stack>
  );
}

/** One line per bucket of a finished mirror pass — empty buckets stay quiet. */
function SyncOutcome({ result }: {
  result: { created: string[]; updated: string[]; pushed: string[]; notes: string[]; failures: string[] };
}) {
  const counts = [
    result.created.length === 0 ? null : `${String(result.created.length)} created`,
    result.updated.length === 0 ? null : `${String(result.updated.length)} updated`,
    result.pushed.length === 0 ? null : `${String(result.pushed.length)} pushed`,
  ].filter((part) => part !== null);

  return (
    <Stack gap="xs">
      <Text size="sm" tone={result.failures.length > 0 ? "danger" : "muted"}>
        {counts.length === 0 ? "Mirrored — nothing changed." : `Mirrored — ${counts.join(", ")}.`}
      </Text>
      {result.notes.map((note) => (
        <Text key={note} size="sm" tone="muted">{note}</Text>
      ))}
      {result.failures.map((failure) => (
        <Text key={failure} size="sm" tone="danger">{failure}</Text>
      ))}
    </Stack>
  );
}

function GfolderView({ data, onNavigate }: RendererProps) {
  const { boxSlug } = useParams({ strict: false });
  const utils = trpc.useUtils();
  const dirPath = parentDir(data.path);
  const listing = useDirectoryListing(dirPath);
  const syncMutation = trpc.drive.syncFolder.useMutation();

  const syncNow = async (): Promise<void> => {
    // Clear the previous pass's outcome first: a stale "nothing changed" sitting
    // under a running sync reads as this sync's answer.
    syncMutation.reset();
    try {
      await syncMutation.mutateAsync({ cardPath: data.path });
      // The pass rewrote the directory and this card: drop every cached read
      // of either, so the list below shows the children the sync just made
      // rather than the ones it replaced.
      void utils.status.browse.invalidate();
      void utils.card.get.invalidate();
      void utils.drive.mounts.invalidate();
    } catch (_e) {
      // Surfaced below through the mutation's own error state.
    }
  };

  const frontmatter = data.frontmatter ?? {};

  return (
    <Stack gap="md" className="p-4">
      <MountHeader path={data.path} frontmatter={frontmatter} />

      <Row gap="sm" align="center" wrap>
        <Button
          id="bbx-gfolder-sync"
          size="sm"
          intent="secondary"
          loading={syncMutation.isPending}
          loadingLabel="Syncing…"
          onClick={() => void syncNow()}
        >
          Sync now
        </Button>
      </Row>

      {syncMutation.error === null ? null : (
        <ErrorText className="p-2">
          {syncMutation.error.message}
        </ErrorText>
      )}
      {syncMutation.data === undefined ? null : (
        <SyncOutcome result={syncMutation.data} />
      )}

      <Stack gap="xs">
        <Text size="sm" weight="semibold" uppercase tone="muted">Mirrored here</Text>
        {listing.isLoading ? <StatusMessage variant="inline" busy>Loading mirrored files…</StatusMessage> : null}
        {listing.error === null ? null : (
          <ErrorText>Error: {listing.error.message}</ErrorText>
        )}
        {listing.data === undefined ? null : (
          <DirectoryListing
            browse={listing.data}
            dirPath={dirPath}
            boxSlug={boxSlug}
            onNavigate={onNavigate}
            omitCardPath={data.path}
            annotate={(card) => <ChildState card={card} />}
          />
        )}
      </Stack>
    </Stack>
  );
}

export const gfolderRenderer: RendererEntry = {
  selector: { type: "gfolder" },
  renderer: { name: "Drive folder", Component: GfolderView, priority: 100 },
};
