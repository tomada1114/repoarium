import type {
  CommitReport,
  IslandReport,
  NavigatorReport,
  Snapshot,
  Touch,
  Update,
} from "../../../src/report.js";
import { buildIsland, type Island } from "./island.js";
import { hash } from "./maths.js";
import type { Commit, Cue, Navigator, Overcharge, Script } from "./world.js";

/** Before this moment everything already stands. */
const LONG_AGO = -30;
/** Seconds of silence after which a navigator concentrates, and then sits down. */
const FOCUS_AFTER = 60;
const REST_AFTER = 600;
/** Seconds between the end of a reply and sitting down. */
const REST_AFTER_REPLY = 10;
/** Seconds without any record after which a navigator is gone; the server agrees. */
const PRESENCE = 1800;
/** Seconds one act is performed when nothing follows it. */
const ACT_LASTS = 12;
/** Seconds between two moves, so that a burst of tools stays readable. */
const STEP = 1.2;
/** Writes to one district within `REWRITE_WINDOW` seconds that overcharge it. */
const REWRITES = 24;
const REWRITE_WINDOW = 300;
const HOT_PLACES = 3;
const COOLS_AFTER = 120;
/** Seconds a finished commit stays in the script; what it built stays longer. */
const COMMIT_STAYS = 3600;
const RING = 17;

/** Where the nth island floats. Later islands never move an earlier one. */
export function placeOf(index: number): { readonly x: number; readonly z: number } {
  let ring = 1;
  let before = 0;
  while (index >= before + ring * 6) {
    before += ring * 6;
    ring += 1;
  }
  const places = ring * 6;
  // Every other place first, so that a ring that is not full is still balanced.
  const nth = index - before;
  const half = places / 2;
  const place = nth < half ? nth * 2 : (nth - half) * 2 + 1;
  const turn = ((place + (ring % 2) * 0.5) / places) * Math.PI * 2;
  return { x: Math.sin(turn) * RING * ring, z: Math.cos(turn) * RING * ring };
}

/** Half the height that shows every island, for `aim` in the view. */
function worldHalf(count: number): number {
  let reach = 0;
  for (let index = 0; index < count; index += 1) {
    const { x, z } = placeOf(index);
    reach = Math.max(reach, Math.hypot(x, z));
  }
  return Math.max(16, (reach + 8) * 0.86);
}

function toIsland(report: IslandReport, index: number): Island {
  return buildIsland({
    kind: report.kind,
    name: report.name,
    seed: report.seed % 100_000,
    ...placeOf(index),
    y: (hash(report.seed, 1) - 0.5) * 2.4,
    districts: report.districts,
  });
}

function slotsIn(island: Island, district: number | null): number[] {
  const all = island.slots.map((_, slot) => slot);
  const mine = all.filter((slot) => island.slots[slot]?.district === district);
  return mine.length > 0 ? mine : all;
}

/** Structures that stand already: taller where you have worked more. */
function standing(report: IslandReport, island: Island, index: number): Commit[] {
  const files = new Map<number, number>();
  for (const { touches } of report.commits) {
    for (const touch of touches) {
      files.set(touch.district, (files.get(touch.district) ?? 0) + touch.files);
    }
  }
  const most = Math.log1p(Math.max(1, ...files.values()));
  const level = island.slots.map(({ district, seed }) => {
    const share = Math.log1p(files.get(district) ?? 0) / most;
    return Math.max(0, Math.ceil(share * 3) - (hash(seed, 9) > 0.6 ? 1 : 0));
  });
  return [0, 1, 2, 3].flatMap((floor): Commit[] => {
    const slots = level.flatMap((height, slot) => (height >= floor ? [slot] : []));
    if (slots.length === 0) return [];
    const at = LONG_AGO + 2 + floor;
    return [{ start: at - 1, at, island: index, slots, push: false }];
  });
}

interface Work {
  readonly slot: number;
  readonly district: number | null;
  readonly start: number;
}

interface Settled {
  readonly at: number;
  readonly touches: readonly Touch[];
}

/** The cues of one navigator, in seconds of the script. */
export function toCues(
  report: NavigatorReport,
  island: Island,
  toTime: (at: number) => number,
): Cue[] {
  const home = Math.floor(hash(report.look, 1) * island.slots.length);
  const quiet = (from: number, until: number): Cue[] =>
    (
      [
        { at: from + ACT_LASTS, act: "stand", slot: -1 },
        { at: from + FOCUS_AFTER, act: "focus", slot: -1 },
        { at: from + REST_AFTER, act: "rest", slot: -1 },
      ] as const
    ).filter(({ at }) => at < until);

  interface Event {
    readonly at: number;
    readonly cue?: Cue;
    readonly ended?: boolean;
  }
  const events: Event[] = [
    ...report.replies.flatMap(({ from, to }): Event[] => [
      { at: toTime(from), cue: { at: toTime(from), act: "stand", slot: -1 } },
      ...(to === null ? [] : [{ at: toTime(to), ended: true }]),
    ]),
    ...report.cues.map(({ at, act, district }): Event => {
      const slots = slotsIn(island, district);
      // The same place for a while, then another one of the same district.
      const pick = hash(report.look, Math.floor(at / 20)) * slots.length;
      const slot = district === null ? -1 : (slots[Math.floor(pick)] ?? 0);
      return { at: toTime(at), cue: { at: toTime(at), act, slot } };
    }),
  ].sort((a, b) => a.at - b.at || Number(a.ended ?? false) - Number(b.ended ?? false));

  const arrival = toTime(report.since);
  // Coming to work looks like waking up, which is what has to be noticed.
  const cues: Cue[] = [{ at: arrival - 0.01, act: "rest", slot: home }];
  const push = (cue: Cue): void => {
    const last = cues.at(-1);
    const slot = cue.slot >= 0 ? cue.slot : (last?.slot ?? home);
    const crowded =
      last !== undefined && last.act !== "rest" && cue.at < last.at + STEP;
    if (crowded && cue.act !== "write") return;
    if (crowded) cues.pop();
    cues.push({ ...cue, at: crowded ? last.at : cue.at, slot });
  };
  let ended = false;
  let from = arrival;
  const last = toTime(report.lastAt);
  for (const [index, event] of events.entries()) {
    const next = events[index + 1]?.at ?? Infinity;
    if (event.at < arrival) {
      ended = event.ended === true;
      continue;
    }
    if (event.cue !== undefined) push(event.cue);
    ended = event.ended === true;
    from = event.at;
    if (ended) {
      const rest = event.at + REST_AFTER_REPLY;
      if (rest < next) cues.push({ at: rest, act: "rest", slot: home });
    } else if (next !== Infinity) quiet(from, next).forEach(push);
  }
  // Thinking leaves records too, so the last silence starts with the last record.
  if (!ended) {
    push({ at: from + ACT_LASTS, act: "stand", slot: -1 });
    quiet(Math.max(from, last), Infinity).slice(1).forEach(push);
  }
  return cues;
}

function toNavigator(
  report: NavigatorReport,
  island: Island,
  toTime: (at: number) => number,
): Navigator {
  const end = report.replies.at(-1)?.to ?? null;
  return {
    island: report.island,
    look: report.look,
    small: report.small,
    enter: toTime(report.since),
    leave:
      report.small && end !== null ? toTime(end) + 6 : toTime(report.lastAt) + PRESENCE,
    cues: toCues(report, island, toTime),
  };
}

/** The place rewritten most lately, if any was rewritten often enough. */
function findOvercharge(
  works: readonly Work[],
  settled: readonly Settled[],
  island: number,
): Overcharge | undefined {
  const districts = new Map<number, number[]>();
  const placesOf = (district: number, from: number): number[] => {
    const counts = new Map<number, number>();
    for (const work of works) {
      if (work.district !== district || work.start < from - REWRITE_WINDOW) continue;
      counts.set(work.slot, (counts.get(work.slot) ?? 0) + 1);
    }
    return [...counts]
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .slice(0, HOT_PLACES)
      .map(([slot]) => slot);
  };
  for (const { district, start } of works) {
    if (district !== null) {
      districts.set(district, [...(districts.get(district) ?? []), start]);
    }
  }
  let latest: Overcharge | undefined;
  for (const [district, starts] of districts) {
    const from = starts.findLast(
      (start, index) =>
        start - (starts[index - REWRITES + 1] ?? -Infinity) <= REWRITE_WINDOW,
    );
    const last = starts.at(-1);
    if (from === undefined || last === undefined) continue;
    const first = starts.find(
      (start, index) =>
        start - (starts[index - REWRITES + 1] ?? -Infinity) <= REWRITE_WINDOW,
    );
    const start = first ?? from;
    const commit = settled.find(
      ({ at, touches }) => at >= last && touches.some((t) => t.district === district),
    );
    const settle = Math.max(start + 3, commit?.at ?? last + COOLS_AFTER);
    if (latest === undefined || settle > latest.settle) {
      latest = {
        island,
        district,
        start,
        peak: start + 3,
        settle,
        slots: placesOf(district, start),
      };
    }
  }
  return latest;
}

/** Turns reports into a script that goes on for as long as they keep coming. */
export class Present {
  private readonly epoch: number;
  private readonly reports: IslandReport[] = [];
  private readonly islands: Island[] = [];
  private readonly births: number[] = [];
  private readonly standing: Commit[][] = [];
  private readonly settled: Settled[][] = [];
  private navigators: readonly NavigatorReport[];

  /** The script's second 0 is the moment of the snapshot. */
  constructor(snapshot: Snapshot) {
    this.epoch = snapshot.at;
    this.navigators = snapshot.navigators;
    for (const report of snapshot.islands) this.add(report, LONG_AGO);
  }

  private readonly toTime = (at: number): number => at - this.epoch;

  private add(report: IslandReport, birth: number): void {
    const index = this.islands.length;
    const island = toIsland(report, index);
    this.reports.push(report);
    this.islands.push(island);
    this.births.push(birth);
    this.standing.push(
      standing(report, island, index).map((commit) => ({
        ...commit,
        start: commit.start - LONG_AGO + birth,
        at: commit.at - LONG_AGO + birth,
      })),
    );
    this.settled.push(
      report.commits
        .map(({ at, touches }) => ({ at: this.toTime(at), touches }))
        .filter(({ at }) => at > -PRESENCE),
    );
  }

  /** @param t - Second of the script that is on screen; nothing new starts before. */
  apply(update: Update, t: number): void {
    this.navigators = update.navigators;
    for (const report of update.islands) this.add(report, t + 0.5);
    for (const { island, commits, pending } of update.changes) {
      const report = this.reports[island];
      if (report === undefined) continue;
      this.reports[island] = { ...report, pending };
      const kept = (this.settled[island] ?? []).filter(
        ({ at }) => at > t - COMMIT_STAYS,
      );
      const added = commits.map(({ at, touches }: CommitReport) => ({
        at: Math.max(this.toTime(at), t + 0.3),
        touches,
      }));
      this.settled[island] = [...kept, ...added];
    }
  }

  /** Writes to an island, whether or not they have been committed since. */
  private worksOn(index: number, navigators: readonly Navigator[]): Work[] {
    return this.navigators
      .flatMap((report, nth): Work[] => {
        if (report.island !== index) return [];
        const cues = navigators[nth]?.cues ?? [];
        return report.cues
          .filter(({ act }) => act === "write")
          .map(({ at, district }) => {
            const start = this.toTime(at);
            // Where the navigator really went, which may have been a moment earlier.
            const cue = cues.findLast((c) => c.act === "write" && c.at <= start + 0.01);
            return { slot: cue?.slot ?? 0, district, start };
          });
      })
      .sort((a, b) => a.start - b.start);
  }

  /** Scaffolds of open work, and the commits that turned them into crystal. */
  private commitsOn(index: number, works: readonly Work[]): Commit[] {
    const island = this.islands[index];
    if (island === undefined) return [];
    const settled = this.settled[index] ?? [];
    const made = new Map<string, Commit>();
    const add = (slot: number, start: number, at: number): void => {
      const key = `${String(slot)}@${String(at)}`;
      if (!made.has(key))
        made.set(key, { start, at, island: index, slots: [slot], push: false });
    };
    for (const { slot, district, start } of works) {
      const end = settled.find(
        ({ at, touches }) =>
          at >= start && touches.some((touch) => touch.district === district),
      );
      add(slot, start, end?.at ?? Infinity);
    }
    for (const { at, touches } of settled) {
      if (at < LONG_AGO) continue;
      for (const { district, files } of touches) {
        const isBuilt = [...made.values()].some(
          (commit) =>
            commit.at === at &&
            island.slots[commit.slots[0] ?? 0]?.district === district,
        );
        if (isBuilt) continue;
        const slots = slotsIn(island, district);
        const count = Math.min(4, slots.length, Math.ceil(Math.log2(files + 1)));
        for (let nth = 0; nth < count; nth += 1) {
          const from = Math.floor(hash(at, district) * slots.length);
          add(slots[(from + nth) % slots.length] ?? 0, at - 1.2, at);
        }
      }
    }
    // Uncommitted change that nobody was seen making.
    for (const { district } of this.reports[index]?.pending ?? []) {
      const isOpen = [...made.values()].some(
        (commit) =>
          commit.at === Infinity &&
          island.slots[commit.slots[0] ?? 0]?.district === district,
      );
      if (!isOpen) add(slotsIn(island, district)[0] ?? 0, LONG_AGO + 10, Infinity);
    }
    return [...made.values()];
  }

  script(): Script {
    const navigators = this.navigators.flatMap((report) => {
      const island = this.islands[report.island];
      return island === undefined ? [] : [toNavigator(report, island, this.toTime)];
    });
    const works = this.islands.map((_, index) => this.worksOn(index, navigators));
    return {
      duration: Infinity,
      islands: [...this.islands],
      births: [...this.births],
      commits: this.islands.flatMap((_, index) => [
        ...(this.standing[index] ?? []),
        ...this.commitsOn(index, works[index] ?? []),
      ]),
      overcharges: works.flatMap(
        (mine, index) => findOvercharge(mine, this.settled[index] ?? [], index) ?? [],
      ),
      navigators,
      camera: [
        { at: 0, x: 0, y: 0, z: 0, half: worldHalf(this.islands.length), turn: 45 },
      ],
      finale: Infinity,
    };
  }
}

/** Whether nothing moves at `t`, so that one drawing is enough. */
export function isStill(script: Script, t: number): boolean {
  const near = (at: number, before: number, after: number): boolean =>
    t > at - before && t < at + after;
  return !(
    script.births.some((at) => near(at, 0.5, 6)) ||
    script.commits.some(({ start, at }) => near(start, 0.5, 9) || near(at, 1, 4)) ||
    script.overcharges.some(({ start, settle }) => t > start && t < settle + 4) ||
    script.navigators.some(({ enter, leave, cues }) => {
      if (near(enter, 0.5, 2) || near(leave, 1, 0.5)) return true;
      if (t < enter || t > leave) return false;
      const index = cues.findLastIndex(({ at }) => at <= t);
      const cue = cues[Math.max(0, index)];
      // Sitting down and the island going dark take a moment.
      return cue !== undefined && (cue.act !== "rest" || t < cue.at + 5);
    })
  );
}

const CLOSE_UP = 6;
const CLOSE_UP_PAUSE = 60;

/** The island whose commit deserves a closer look at `t`, if any. */
export function closeUpAt(script: Script, t: number): number | undefined {
  let last = -Infinity;
  const commits = script.commits
    .filter(({ at }) => at > 0 && at < t + 2)
    .sort((a, b) => a.at - b.at);
  for (const { at, island } of commits) {
    const start = at - 1.5;
    if (start < last + CLOSE_UP_PAUSE) continue;
    last = start;
    if (t >= start && t < start + CLOSE_UP) return island;
  }
  return undefined;
}
