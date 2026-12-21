import { existsSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import {
  findRepository,
  readNewCommits,
  readPending,
  readRepository,
  type OwnCommit,
} from "./git.js";
import { createLocator, findCheckouts } from "./locate.js";
import type { AgentRecord, Target } from "./record.js";
import type {
  CommitReport,
  IslandChange,
  IslandReport,
  NavigatorReport,
  Snapshot,
  Touch,
  Update,
} from "./report.js";
import {
  listSessionFiles,
  readSession,
  sizeOf,
  type Session,
  type SessionFile,
} from "./sessions.js";
import {
  reportIsland,
  reportNavigator,
  type IslandReporter,
  type Spot,
} from "./snapshot.js";

/** Seconds without a record after which a navigator has left. */
export const PRESENCE = 1800;
/** Seconds between two looks for session files that nobody has written to yet. */
const LISTING = 10;
/** Seconds between two looks at uncommitted change where somebody works. */
const PENDING_AT_WORK = 5;
/** Seconds between two such looks at the other islands, one after another. */
const PENDING_ELSEWHERE = 3;
/** Seconds a commit may be older than the last look, for clocks and slow writes. */
const OVERLAP = 120;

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

/** When a checkout's history last moved, over all worktrees; reads times only. */
async function movedAt(common: string): Promise<number> {
  const logs = [path.join(common, "logs", "HEAD")];
  try {
    for (const tree of await readdir(path.join(common, "worktrees"))) {
      logs.push(path.join(common, "worktrees", tree, "logs", "HEAD"));
    }
  } catch {
    // No worktrees.
  }
  const times = await Promise.all(
    logs.map(async (log) => {
      try {
        return (await stat(log)).mtimeMs;
      } catch {
        return 0;
      }
    }),
  );
  return Math.max(...times);
}

interface Known {
  /** The main checkout, which stands for all worktrees of the repository. */
  readonly folder: string;
  readonly common: string;
  readonly reporter: IslandReporter;
  readonly seen: Set<number>;
  commits: readonly CommitReport[];
  pending: readonly Touch[] | null;
  moved: number;
  checked: number;
  pendingAt: number;
}

export interface WorldOptions {
  readonly claudeHome: string;
  readonly codexHome: string;
  /** Folders whose repositories are added to the ones in the records. */
  readonly folders: readonly string[];
  /** Seconds since 1970. */
  readonly now: number;
}

/** Everything known about this computer, and the only way to learn more. */
export class World {
  private readonly options: WorldOptions;
  private readonly locate = createLocator();
  private readonly sessions = new Map<string, { size: number; session: Session }>();
  private files: readonly SessionFile[] = [];
  private listedAt = -Infinity;
  /** Common folder of each checkout, or `undefined` for one that is no island. */
  private readonly checkouts = new Map<string, string | undefined>();
  private readonly known: Known[] = [];
  private readonly numbers = new Map<string, number>();
  private navigators: readonly NavigatorReport[] = [];
  private at: number;
  private turn = 0;
  private turnedAt = -Infinity;

  private constructor(options: WorldOptions) {
    this.options = options;
    this.at = options.now;
  }

  /** Reads both agents and Git once, but leaves uncommitted change to `look`. */
  static async open(options: WorldOptions): Promise<World> {
    const world = new World(options);
    const named = await Promise.all(options.folders.map(findCheckouts));
    await world.readSessions(options.now);
    await world.addCheckouts(new Set([...named.flat(), ...world.tops()]));
    world.navigators = world.reportNavigators(options.now);
    return world;
  }

  snapshot(): Snapshot {
    return {
      at: this.at,
      islands: this.known.map((island) => this.reportOf(island)),
      navigators: this.navigators,
    };
  }

  /** Looks again, and says what is new; `undefined` when nothing is. */
  async look(now: number): Promise<Update | undefined> {
    this.at = now;
    const before = this.known.length;
    if (await this.readSessions(now)) await this.addCheckouts(this.tops());
    const navigators = this.reportNavigators(now);
    const moved = JSON.stringify(navigators) !== JSON.stringify(this.navigators);
    this.navigators = navigators;

    const changes = await this.readChanges(now, before);
    const islands = this.known.slice(before).map((island) => this.reportOf(island));
    if (!moved && changes.length === 0 && islands.length === 0) return undefined;
    return { at: now, islands, changes, navigators };
  }

  private reportOf({ reporter, commits, pending }: Known): IslandReport {
    return { ...reporter.first, commits, pending };
  }

  /** Reads the session files that grew. Says whether any did. */
  private async readSessions(now: number): Promise<boolean> {
    const since = now - PRESENCE;
    if (now - this.listedAt >= LISTING) {
      this.listedAt = now;
      this.files = await listSessionFiles(
        this.options.claudeHome,
        this.options.codexHome,
      );
    } else {
      this.files = await Promise.all(
        this.files.map(async (file) =>
          file.changed < since ? file : ((await sizeOf(file)) ?? file),
        ),
      );
    }
    const grown = this.files.filter(
      ({ file, size }) => this.sessions.get(file)?.size !== size,
    );
    await mapLimited(grown, 16, async (file) => {
      const session = await readSession(file, since);
      if (session !== undefined) {
        this.sessions.set(file.file, { size: file.size, session });
      }
    });
    return grown.length > 0;
  }

  /** Checkouts named in the records that have not been looked at yet. */
  private tops(): Set<string> {
    const tops = new Set<string>();
    const visit = ({ cwd, actions }: AgentRecord): void => {
      const targets = actions.flatMap(({ target }) => target ?? []);
      if (cwd !== undefined) targets.push({ kind: "folder", path: cwd });
      for (const target of targets) {
        const top = this.locate(target)?.top;
        if (top !== undefined && !this.checkouts.has(top)) tops.add(top);
      }
    };
    for (const { session } of this.sessions.values()) {
      session.edges.forEach(visit);
      session.recent.forEach(visit);
    }
    return tops;
  }

  private async addCheckouts(tops: ReadonlySet<string>): Promise<void> {
    const folders = new Map<string, string>();
    await mapLimited([...tops], 8, async (top) => {
      const found = await findRepository(top);
      this.checkouts.set(top, found?.common);
      if (found === undefined || this.numbers.has(found.common)) return;
      const main = path.dirname(found.common);
      const isMain = path.basename(found.common) === ".git" && existsSync(main);
      folders.set(found.common, isMain ? main : found.top);
    });
    const built = await mapLimited(
      [...folders],
      16,
      async ([common, folder]): Promise<Known | undefined> => {
        const moved = await movedAt(common);
        const repository = await readRepository(folder);
        if (repository === undefined) return undefined;
        const reporter = reportIsland(
          { folder, name: path.basename(folder) },
          repository,
        );
        const { commits } = reporter.first;
        return {
          folder,
          common,
          reporter,
          seen: new Set(commits.map(({ at }) => at)),
          commits,
          pending: null,
          moved,
          checked: this.at,
          pendingAt: -Infinity,
        };
      },
    );
    const added = built
      .filter((island) => island !== undefined)
      .sort(
        (a, b) =>
          (a.commits[0]?.at ?? 0) - (b.commits[0]?.at ?? 0) ||
          a.reporter.first.seed - b.reporter.first.seed,
      );
    for (const island of added) {
      this.numbers.set(island.common, this.known.length);
      this.known.push(island);
    }
  }

  private async readChanges(now: number, count: number): Promise<IslandChange[]> {
    const working = new Set(
      this.navigators
        .filter(({ lastAt }) => now - lastAt < 60)
        .map(({ island }) => island),
    );
    const isTurn = now - this.turnedAt >= PENDING_ELSEWHERE;
    if (isTurn) {
      this.turnedAt = now;
      this.turn += 1;
    }
    const changes = await mapLimited(
      this.known.slice(0, count).map((island, index) => ({ island, index })),
      8,
      async ({ island, index }): Promise<IslandChange | undefined> => {
        const commits = await this.readCommits(island, now);
        const due =
          commits.length > 0 ||
          island.pendingAt === -Infinity ||
          (working.has(index) && now - island.pendingAt >= PENDING_AT_WORK) ||
          (isTurn && this.turn % count === index);
        const before = JSON.stringify(island.pending);
        if (due) {
          island.pendingAt = now;
          island.pending = island.reporter.pending(await readPending(island.folder));
        }
        const same = JSON.stringify(island.pending) === before;
        if (commits.length === 0 && same) return undefined;
        return { island: index, commits, pending: island.pending };
      },
    );
    return changes.filter((change) => change !== undefined);
  }

  private async readCommits(
    island: Known,
    now: number,
  ): Promise<readonly CommitReport[]> {
    const moved = await movedAt(island.common);
    if (moved === island.moved) return [];
    const found = await readNewCommits(island.folder, island.checked - OVERLAP);
    island.moved = moved;
    island.checked = now;
    const fresh = found.filter(({ at }: OwnCommit) => !island.seen.has(at));
    for (const { at } of fresh) island.seen.add(at);
    const commits = island.reporter.commits(fresh);
    island.commits = [...island.commits, ...commits].sort((a, b) => a.at - b.at);
    return commits;
  }

  private reportNavigators(now: number): NavigatorReport[] {
    const spotOf = (target: Target): Spot | undefined => {
      const located = this.locate(target);
      if (located === undefined) return undefined;
      const island = this.numbers.get(this.checkouts.get(located.top) ?? "");
      const plan = this.known[island ?? -1]?.reporter.plan;
      if (island === undefined || plan === undefined) return undefined;
      if (located.inside === "") return { island, district: null };
      // A folder needs its slash to be told from a file at the top.
      const inside = target.kind === "folder" ? `${located.inside}/` : located.inside;
      return { island, district: plan.of(inside) };
    };
    return [...this.sessions.values()]
      .flatMap(({ session }) => {
        const recent = session.recent.filter(({ at }) => at >= now - PRESENCE);
        return reportNavigator({ ...session, recent }, spotOf) ?? [];
      })
      .sort((a, b) => a.look - b.look);
  }
}
