import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";

import {
  findRepository,
  readRepository,
  type Change,
  type OwnCommit,
  type Repository,
} from "./git.js";
import { createLocator, findCheckouts } from "./locate.js";
import {
  isUnwritten,
  kindOf,
  planDistricts,
  type DistrictPlan,
  type IslandKind,
} from "./place.js";
import type { Act, AgentRecord, Target } from "./record.js";
import { listSessionFiles, readSession, type Session } from "./sessions.js";

/** How much changed in one district. */
export interface Touch {
  readonly district: number;
  readonly files: number;
  /** Of those files, the ones none of your earlier commits had touched. */
  readonly fresh: number;
  readonly added: number;
  readonly removed: number;
}

export interface CommitReport {
  /** Seconds since 1970, like every time in a snapshot. */
  readonly at: number;
  readonly touches: readonly Touch[];
}

export interface IslandReport {
  /** Fixes shape and place for as long as the repository stays in its folder. */
  readonly seed: number;
  readonly name: string;
  readonly kind: IslandKind;
  /** Files in each district; the last one is shared by all remaining folders. */
  readonly districts: readonly number[];
  /** Your own commits, oldest first. The island is born with the first. */
  readonly commits: readonly CommitReport[];
  /** Uncommitted change, or `null` where it cannot be read safely. */
  readonly pending: readonly Touch[] | null;
}

export interface CueReport {
  readonly at: number;
  readonly act: Act;
  /** `null` when the work was not in one particular district. */
  readonly district: number | null;
}

export interface NavigatorReport {
  /** Fixes head shape and colour for the whole session. */
  readonly look: number;
  /** Index into `islands`. */
  readonly island: number;
  /** A sub-agent. */
  readonly small: boolean;
  readonly lastAt: number;
  /** When the reply ended, or `null` while it is still running. */
  readonly endedAt: number | null;
  readonly cues: readonly CueReport[];
}

/** Everything the browser ever receives. Whatever is not listed here stays behind. */
export interface Snapshot {
  readonly at: number;
  readonly islands: readonly IslandReport[];
  readonly navigators: readonly NavigatorReport[];
}

/** Seconds without a record after which a navigator has left. */
export const PRESENCE = 1800;

/** A number that stands for a private text without saying it. */
function numberFor(text: string): number {
  return createHash("sha256").update(text).digest().readUInt32BE(0);
}

function toTouches(
  changes: readonly Change[],
  plan: DistrictPlan,
  isFresh: (change: Change) => boolean,
): Touch[] {
  const touches = new Map<number, Touch>();
  for (const change of changes) {
    if (isUnwritten(change.file)) continue;
    const district = plan.of(change.file);
    const so = touches.get(district);
    touches.set(district, {
      district,
      files: (so?.files ?? 0) + 1,
      fresh: (so?.fresh ?? 0) + (isFresh(change) ? 1 : 0),
      added: (so?.added ?? 0) + change.added,
      removed: (so?.removed ?? 0) + change.removed,
    });
  }
  return [...touches.values()].sort((a, b) => a.district - b.district);
}

/** Turns what Git said into what may leave: file and folder names become numbers. */
export function reportIsland(
  place: { readonly folder: string; readonly name: string },
  repository: Repository,
  plan: DistrictPlan,
): IslandReport {
  const touched = new Set<string>();
  const isFresh = ({ file, from }: Change): boolean =>
    !touched.has(file) && (from === undefined || !touched.has(from));
  const toCommit = ({ at, changes }: OwnCommit): CommitReport => {
    const touches = toTouches(changes, plan, isFresh);
    for (const { file } of changes) touched.add(file);
    return { at, touches };
  };
  const commits = repository.commits.map(toCommit);
  return {
    seed: numberFor(place.folder),
    name: place.name,
    kind: kindOf(repository.files),
    districts: plan.sizes,
    commits,
    pending:
      repository.pending === undefined
        ? null
        : toTouches(repository.pending, plan, isFresh),
  };
}

/** Where a target is in the world. */
export interface Spot {
  readonly island: number;
  readonly district: number | null;
}

/** One session as a navigator on the island where it worked last. */
export function reportNavigator(
  session: Pick<Session, "id" | "small" | "recent" | "edges">,
  spotOf: (target: Target) => Spot | undefined,
): NavigatorReport | undefined {
  const last = session.recent.at(-1);
  if (last === undefined) return undefined;
  const cues: (CueReport & { readonly island: number })[] = [];
  let endedAt: number | null = null;
  for (const { at, actions, reply } of session.recent) {
    if (reply !== undefined) endedAt = reply === "ended" ? at : null;
    for (const { act, target } of actions) {
      // An action without a place happens wherever the navigator already is.
      const spot = target === undefined ? undefined : spotOf(target);
      const island = target === undefined ? cues.at(-1)?.island : spot?.island;
      if (island === undefined) continue;
      cues.push({ at, act, district: spot?.district ?? null, island });
    }
  }
  const cwd = [...session.edges, ...session.recent].findLast(
    (record: AgentRecord) => record.cwd !== undefined,
  )?.cwd;
  const home = cwd === undefined ? undefined : spotOf({ kind: "folder", path: cwd });
  const island = cues.at(-1)?.island ?? home?.island;
  if (island === undefined) return undefined;
  return {
    look: numberFor(session.id),
    island,
    small: session.small,
    lastAt: last.at,
    endedAt,
    cues: cues
      .filter((cue) => cue.island === island)
      .map(({ at, act, district }) => ({ at, act, district })),
  };
}

/** Runs `work` over all items, a few at a time, keeping their order. */
export async function mapLimited<T, R>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  const worker = async (): Promise<void> => {
    for (let index = next++; index < items.length; index = next++) {
      results[index] = await work(items[index] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

interface Checkout {
  /** The main checkout, which stands for all worktrees of the repository. */
  readonly folder: string;
  readonly common: string;
}

async function toCheckout(top: string): Promise<Checkout | undefined> {
  const found = await findRepository(top);
  if (found === undefined) return undefined;
  const { common } = found;
  const main = path.dirname(common);
  const isMain = path.basename(common) === ".git" && existsSync(main);
  return { folder: isMain ? main : found.top, common };
}

export interface SnapshotOptions {
  readonly claudeHome: string;
  readonly codexHome: string;
  /** Folders whose repositories are added to the ones in the records. */
  readonly folders: readonly string[];
  /** Seconds since 1970. */
  readonly now: number;
}

/** Reads both agents and Git, and keeps only what the browser may have. */
export async function takeSnapshot(options: SnapshotOptions): Promise<Snapshot> {
  const since = options.now - PRESENCE;
  const files = await listSessionFiles(options.claudeHome, options.codexHome);
  const read = await mapLimited(files, 16, (file) => readSession(file, since));
  const sessions = read.filter((session) => session !== undefined);

  const locate = createLocator();
  const tops = new Set(
    (await Promise.all(options.folders.map((folder) => findCheckouts(folder)))).flat(),
  );
  for (const { cwd, actions } of sessions.flatMap(({ edges, recent }) => [
    ...edges,
    ...recent,
  ])) {
    const targets = actions.flatMap(({ target }) => target ?? []);
    if (cwd !== undefined) targets.push({ kind: "folder", path: cwd });
    for (const target of targets) {
      const top = locate(target)?.top;
      if (top !== undefined) tops.add(top);
    }
  }

  const checkouts = new Map<string, string>();
  const folders = new Map<string, string>();
  await mapLimited([...tops], 8, async (top) => {
    const checkout = await toCheckout(top);
    if (checkout === undefined) return;
    checkouts.set(top, checkout.common);
    folders.set(checkout.common, checkout.folder);
  });

  const built = await mapLimited([...folders], 8, async ([common, folder]) => {
    const repository = await readRepository(folder);
    if (repository === undefined) return undefined;
    const written = repository.files.filter((file) => !isUnwritten(file));
    const plan = planDistricts(written);
    const place = { folder, name: path.basename(folder) };
    const island = reportIsland(place, { ...repository, files: written }, plan);
    return { common, plan, island };
  });
  const islands = built
    .filter((entry) => entry !== undefined)
    .sort(
      (a, b) =>
        (a.island.commits[0]?.at ?? 0) - (b.island.commits[0]?.at ?? 0) ||
        a.island.seed - b.island.seed,
    );
  const numbers = new Map(islands.map(({ common }, index) => [common, index]));

  const spotOf = (target: Target): Spot | undefined => {
    const located = locate(target);
    if (located === undefined) return undefined;
    const island = numbers.get(checkouts.get(located.top) ?? "");
    const plan = islands[island ?? -1]?.plan;
    if (island === undefined || plan === undefined) return undefined;
    if (located.inside === "") return { island, district: null };
    // A folder needs its slash to be told from a file at the top.
    const inside = target.kind === "folder" ? `${located.inside}/` : located.inside;
    return { island, district: plan.of(inside) };
  };
  return {
    at: options.now,
    islands: islands.map(({ island }) => island),
    navigators: sessions
      .flatMap((session) => reportNavigator(session, spotOf) ?? [])
      .sort((a, b) => a.look - b.look),
  };
}
