import { buildIsland, type Island } from "./island.js";
import { createRandom } from "./maths.js";
import type { Commit, Cue, Navigator, Overcharge, Script } from "./world.js";

/** Made-up repositories: nothing here comes from a real computer. */
function demoIslands(): Island[] {
  return [
    buildIsland({
      kind: "circuit-city",
      name: "lantern-ui",
      seed: 11,
      ...onScreen(-11.5, 5.5),
      y: 0,
    }),
    buildIsland({
      kind: "data-forest",
      name: "tide-model",
      seed: 27,
      ...onScreen(11.5, 5.5),
      y: 0.6,
    }),
    buildIsland({
      kind: "foundry",
      name: "ember-db",
      seed: 5,
      ...onScreen(0, -17.5),
      y: 1.2,
    }),
  ];
}

/** Ground position from "right" and "towards the viewer" at the default angle. */
function onScreen(right: number, near: number): { x: number; z: number } {
  return { x: (right + near) * Math.SQRT1_2, z: (near - right) * Math.SQRT1_2 };
}

const COMMITS = 50;
const CITY = 0;
const FOREST = 1;
const FOUNDRY = 2;

/** Which repository each of the 50 commits belongs to. */
function repositoryOf(index: number): number {
  if (index < 13) return CITY;
  if (index < 26) return index % 6 === 5 ? CITY : FOREST;
  if (index < 39) return index % 7 === 4 ? FOREST : FOUNDRY;
  return index % 3;
}

function growthTime(index: number): number {
  return 1.35 + 14.65 * (index / (COMMITS - 1));
}

/** The district that holds the most slots, so that overcharge has a stage. */
function busiestDistrict(island: Island): number {
  const counts = new Map<number, number>();
  for (const { district } of island.slots) {
    counts.set(district, (counts.get(district) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 0;
}

/** Twenty seconds in which three repositories grow out of nothing. */
export function growthScript(): Script {
  const islands = demoIslands();
  const random = createRandom(2026);
  const foundry = islands[FOUNDRY];
  const overcharge: Overcharge = {
    island: FOUNDRY,
    district: foundry === undefined ? 0 : busiestDistrict(foundry),
    start: 10.4,
    peak: 11.9,
    settle: 12.9,
  };

  const totals = islands.map(
    (_, island) =>
      Array.from({ length: COMMITS }, (_unused, i) => repositoryOf(i)).filter(
        (repository) => repository === island,
      ).length,
  );
  const seen = islands.map(() => 0);
  const placed = islands.map(() => 0);
  const commits: Commit[] = [];
  for (let index = 0; index < COMMITS; index += 1) {
    const island = repositoryOf(index);
    const slots = islands[island]?.slots ?? [];
    const nth = (seen[island] ?? 0) + 1;
    seen[island] = nth;
    const already = placed[island] ?? 0;
    const target = Math.ceil((slots.length * nth) / Math.max(1, totals[island] ?? 1));
    const touched: number[] = [];
    for (let slot = already; slot < target; slot += 1) touched.push(slot);
    placed[island] = Math.max(already, target);
    if (already > 2) {
      touched.push(Math.floor(random() * already), Math.floor(random() * already));
    }
    const at = growthTime(index);
    if (island === FOUNDRY && at > overcharge.start && at < overcharge.settle) {
      for (const [slot, { district }] of slots.entries()) {
        if (district === overcharge.district) touched.push(slot);
      }
    }
    commits.push({
      start: at - 0.62,
      at,
      island,
      slots: [...new Set(touched)],
      push: index % 5 === 4,
    });
  }

  const births = [0.45, growthTime(13) - 1, growthTime(26) - 1];
  const navigators = islands.flatMap((_, island) =>
    [0, 1].map((turn) => crew(commits, births, island, turn)),
  );

  const at = (index: number) => islands[index] ?? { x: 0, y: 0, z: 0 };
  const near = (index: number, time: number, half: number, turn: number) => ({
    at: time,
    x: at(index).x,
    y: at(index).y + 0.4,
    z: at(index).z,
    half,
    turn,
  });
  return {
    duration: 20,
    islands,
    births,
    commits,
    overcharges: [overcharge],
    navigators,
    camera: [
      { at: 0, x: 0, y: 3, z: 0, half: 4.2, turn: -48 },
      { at: 0.35, x: 0, y: 3, z: 0, half: 4.6, turn: -48 },
      near(CITY, 1.25, 6.6, -45),
      near(CITY, 4.1, 9, -28),
      near(FOREST, 5.2, 7.6, -22),
      near(FOREST, 8.0, 9.2, -8),
      near(FOUNDRY, 9.1, 8.2, 0),
      near(FOUNDRY, 11.4, 9, 9),
      near(FOUNDRY, 13.3, 9.4, 16),
      { at: 15.6, x: 0, y: 0.6, z: 0, half: 19, turn: 45 },
      { at: 17.4, x: 1.6, y: -1.4, z: 1.6, half: 20, turn: 45 },
      { at: 20, x: 1.9, y: -1.4, z: 1.9, half: 20.6, turn: 45 },
    ],
    finale: 16.6,
  };
}

/** One of an island's two navigators: it takes every other commit there. */
function crew(
  commits: readonly Commit[],
  births: readonly number[],
  island: number,
  turn: number,
): Navigator {
  const birth = births[island] ?? 0;
  const mine = commits.filter((c) => c.island === island);
  const cues: Cue[] = [{ at: birth, act: "stand", slot: turn }];
  for (const [index, commit] of mine.entries()) {
    if (index % 2 !== turn) continue;
    const goal = commit.slots[turn] ?? commit.slots[0] ?? 0;
    const time = Math.max(commit.start, (cues.at(-1)?.at ?? 0) + 0.05);
    cues.push({ at: time, act: "write", slot: goal });
  }
  cues.push({ at: 16.5, act: "stand", slot: cues.at(-1)?.slot ?? 0 });
  return {
    island,
    look: island * 2 + turn,
    small: false,
    enter: birth + 0.55 + turn * 0.35,
    leave: Infinity,
    cues,
  };
}

/** Everything already stands; this many seconds of work then repeat. */
export const LIVE_LOOP = 90;

/** A quiet world in which four sessions come and go. */
export function liveScript(): Script {
  const islands = demoIslands();
  const standing: Commit[] = islands.map((island, index) => ({
    start: -20,
    at: -19,
    island: index,
    slots: island.slots.map((_, slot) => slot),
    push: false,
  }));
  const foundry = islands[FOUNDRY];
  const hot = foundry === undefined ? 0 : busiestDistrict(foundry);
  const hotSlots = (foundry?.slots ?? []).flatMap(({ district }, slot) =>
    district === hot ? [slot] : [],
  );
  const work = (
    island: number,
    start: number,
    at: number,
    slots: readonly number[],
    push: boolean,
  ): Commit => ({ island, start, at, slots, push });

  return {
    duration: LIVE_LOOP,
    islands,
    births: [-30, -30, -30],
    commits: [
      ...standing,
      work(CITY, 9, 30, [3], true),
      work(CITY, 14, 30, [7], true),
      work(CITY, 20, 30, [10], true),
      work(CITY, 24, 30, [1], true),
      work(FOREST, 41, 58, [4], false),
      work(FOREST, 46, 58, [9], false),
      work(FOREST, 52, 58, [12], false),
      work(FOUNDRY, 62, 80, hotSlots, true),
    ],
    overcharges: [{ island: FOUNDRY, district: hot, start: 64, peak: 74, settle: 80 }],
    navigators: [
      {
        island: CITY,
        look: 0,
        small: false,
        enter: -5,
        leave: Infinity,
        cues: [
          { at: -5, act: "rest", slot: 2 },
          { at: 5, act: "read", slot: 5 },
          { at: 8, act: "write", slot: 3 },
          { at: 13.5, act: "write", slot: 7 },
          { at: 18, act: "execute", slot: 7 },
          { at: 23.5, act: "write", slot: 1 },
          { at: 31, act: "focus", slot: 1 },
          { at: 42, act: "rest", slot: 2 },
        ],
      },
      {
        island: CITY,
        look: 0,
        small: true,
        enter: 15,
        leave: 33,
        cues: [
          { at: 15, act: "read", slot: 7 },
          { at: 19.5, act: "write", slot: 10 },
          { at: 30.5, act: "stand", slot: 2 },
        ],
      },
      {
        island: FOREST,
        look: 3,
        small: false,
        enter: -5,
        leave: Infinity,
        cues: [
          { at: -5, act: "rest", slot: 1 },
          { at: 36, act: "search", slot: 6 },
          { at: 40.5, act: "write", slot: 4 },
          { at: 45.5, act: "write", slot: 9 },
          { at: 51.5, act: "write", slot: 12 },
          { at: 59, act: "focus", slot: 12 },
          { at: 68, act: "rest", slot: 1 },
        ],
      },
      {
        island: FOUNDRY,
        look: 4,
        small: false,
        enter: -5,
        leave: Infinity,
        cues: [
          { at: -5, act: "rest", slot: 0 },
          { at: 61, act: "write", slot: hotSlots[0] ?? 0 },
          { at: 65, act: "write", slot: hotSlots[1] ?? 0 },
          { at: 69, act: "write", slot: hotSlots[0] ?? 0 },
          { at: 73, act: "write", slot: hotSlots[2] ?? 0 },
          { at: 77, act: "write", slot: hotSlots[1] ?? 0 },
          { at: 82, act: "rest", slot: 0 },
        ],
      },
    ],
    camera: [{ at: 0, x: 0, y: 1.6, z: 0, half: 19, turn: 45 }],
    finale: Infinity,
  };
}

/**
 * Everybody rests, and at each start one navigator gets to work for a while.
 *
 * @param starts - Seconds, ascending.
 */
export function trialScript(starts: readonly number[]): Script {
  const live = liveScript();
  const navigators = live.navigators
    .filter(({ small }) => !small)
    .map((navigator, index, all): Navigator => {
      const home = navigator.cues[0]?.slot ?? 0;
      const mine = starts.filter((_, turn) => (turn * 2) % all.length === index);
      return {
        ...navigator,
        cues: [
          { at: -5, act: "rest", slot: home },
          ...mine.flatMap((at): Cue[] => [
            { at, act: "read", slot: home + 3 },
            { at: at + 4, act: "write", slot: home + 5 },
            { at: at + 14, act: "write", slot: home + 2 },
            { at: at + 28, act: "rest", slot: home },
          ]),
        ],
      };
    });
  return {
    ...live,
    duration: (starts.at(-1) ?? 0) + 60,
    commits: live.commits.filter(({ at }) => at < 0),
    overcharges: [],
    navigators,
  };
}
