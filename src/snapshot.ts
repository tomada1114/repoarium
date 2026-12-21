import { createHash } from "node:crypto";

import type { Change, OwnCommit, Repository } from "./git.js";
import { isUnwritten, kindOf, planDistricts, type DistrictPlan } from "./place.js";
import type { AgentRecord, Target } from "./record.js";
import type {
  CommitReport,
  CueReport,
  IslandReport,
  NavigatorReport,
  ReplyReport,
  Touch,
} from "./report.js";
import type { Session } from "./sessions.js";

/** A number that stands for a private text without saying it. */
function numberFor(text: string): number {
  return createHash("sha256").update(text).digest().readUInt32BE(0);
}

function sum(a: number | null, b: number | null): number | null {
  return a === null || b === null ? null : a + b;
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
      added: sum(so === undefined ? 0 : so.added, change.added),
      removed: sum(so === undefined ? 0 : so.removed, change.removed),
    });
  }
  return [...touches.values()].sort((a, b) => a.district - b.district);
}

/** Turns what Git says about one repository into what may leave. */
export interface IslandReporter {
  readonly plan: DistrictPlan;
  readonly first: IslandReport;
  /** Reports commits newer than all before, and remembers their files. */
  readonly commits: (commits: readonly OwnCommit[]) => CommitReport[];
  readonly pending: (changes: readonly Change[] | undefined) => Touch[] | null;
}

/** File and folder names become numbers here, and stay behind. */
export function reportIsland(
  place: { readonly folder: string; readonly name: string },
  repository: Repository,
): IslandReporter {
  const files = repository.files.filter((file) => !isUnwritten(file));
  const plan = planDistricts(files);
  const touched = new Set<string>();
  const isFresh = ({ file, from }: Change): boolean =>
    !touched.has(file) && (from === undefined || !touched.has(from));
  const commits = (list: readonly OwnCommit[]): CommitReport[] =>
    list.map(({ at, changes }) => {
      const touches = toTouches(changes, plan, isFresh);
      for (const { file } of changes) touched.add(file);
      return { at, touches };
    });
  const pending = (changes: readonly Change[] | undefined): Touch[] | null =>
    changes === undefined ? null : toTouches(changes, plan, isFresh);
  const first: IslandReport = {
    seed: numberFor(place.folder),
    name: place.name,
    kind: kindOf(files),
    districts: plan.sizes,
    commits: commits(repository.commits),
    pending: null,
  };
  return { plan, first, commits, pending };
}

/** Where a target is in the world. */
export interface Spot {
  readonly island: number;
  readonly district: number | null;
}

function toReplies(records: readonly AgentRecord[]): ReplyReport[] {
  const replies: ReplyReport[] = [];
  for (const { at, reply } of records) {
    const last = replies.at(-1);
    const open = last?.to === null ? last : undefined;
    if (reply === "running" && open === undefined) replies.push({ from: at, to: null });
    if (reply === "ended") {
      if (open !== undefined) replies.pop();
      // The end is also said more than once.
      if (open !== undefined || last === undefined) {
        replies.push({ from: open?.from ?? at, to: at });
      }
    }
  }
  return replies;
}

/** One session as a navigator on the island where it worked last. */
export function reportNavigator(
  session: Pick<Session, "id" | "small" | "recent" | "edges">,
  spotOf: (target: Target) => Spot | undefined,
): NavigatorReport | undefined {
  const { recent } = session;
  const last = recent.at(-1);
  if (last === undefined) return undefined;
  const cues: (CueReport & { readonly island: number })[] = [];
  for (const { at, actions } of recent) {
    for (const { act, target } of actions) {
      // An action without a place happens wherever the navigator already is.
      const spot = target === undefined ? undefined : spotOf(target);
      const island = target === undefined ? cues.at(-1)?.island : spot?.island;
      if (island === undefined) continue;
      cues.push({ at, act, district: spot?.district ?? null, island });
    }
  }
  const cwd = [...session.edges, ...recent].findLast(
    (record) => record.cwd !== undefined,
  )?.cwd;
  const home = cwd === undefined ? undefined : spotOf({ kind: "folder", path: cwd });
  const island = cues.at(-1)?.island ?? home?.island;
  if (island === undefined) return undefined;
  const elsewhere = cues.findLastIndex((cue) => cue.island !== island);
  const here = cues.slice(elsewhere + 1);
  return {
    look: numberFor(session.id),
    island,
    small: session.small,
    since: (elsewhere < 0 ? recent[0]?.at : here[0]?.at) ?? last.at,
    lastAt: last.at,
    replies: toReplies(recent),
    cues: here.map(({ at, act, district }) => ({ at, act, district })),
  };
}
