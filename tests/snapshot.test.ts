import { describe, expect, it } from "vitest";

import { gitEnvironment, parseChanges, parseLog } from "../src/git.js";
import { isUnwritten, kindOf, MAX_DISTRICTS, planDistricts } from "../src/place.js";
import type { AgentRecord } from "../src/record.js";
import { mapLimited } from "../src/observe.js";
import { reportIsland, reportNavigator, type Spot } from "../src/snapshot.js";

describe("gitEnvironment", () => {
  it("drops what redirects Git and keeps the rest", () => {
    const made = gitEnvironment({ PATH: "/bin", GIT_DIR: "/x", GIT_TRACE: "/log" });
    expect(made).toMatchObject({
      PATH: "/bin",
      GIT_OPTIONAL_LOCKS: "0",
      GIT_NO_LAZY_FETCH: "1",
      GIT_ALLOW_PROTOCOL: "",
    });
    expect(made).not.toHaveProperty("GIT_DIR");
    expect(made).not.toHaveProperty("GIT_TRACE");
  });
});

describe("parseLog", () => {
  it("orders commits by time and reads amounts, moves and binary files", () => {
    const out = [
      "\u0001200",
      "\n3\t1\tsrc/new name.ts",
      "-\t-\tlogo.png",
      "0\t0\t",
      "old/a.ts",
      "new/a.ts",
      "\u0001100",
      "",
    ].join("\0");
    expect(parseLog(out)).toEqual([
      { at: 100, changes: [] },
      {
        at: 200,
        changes: [
          { file: "src/new name.ts", from: undefined, added: 3, removed: 1 },
          { file: "logo.png", from: undefined, added: 0, removed: 0 },
          { file: "new/a.ts", from: "old/a.ts", added: 0, removed: 0 },
        ],
      },
    ]);
  });

  it("gives nothing for nothing", () => {
    expect(parseLog("")).toEqual([]);
  });

  it("reads paths that come without amounts", () => {
    expect(parseChanges(["a.ts", "", "日本/🙂.ts"]).map(({ file }) => file)).toEqual([
      "a.ts",
      "日本/🙂.ts",
    ]);
  });
});

describe("kindOf", () => {
  it.each([
    ["circuit-city", ["a.ts", "b.jsx", "c.py"]],
    ["data-forest", ["a.py", "b.ipynb", "c.rs"]],
    ["foundry", ["main.c", "main.h"]],
    ["crystal-garden", ["App.swift", "build.sh", "test.sh", "README.md"]],
    ["orbital-port", ["main.go"]],
    ["archive", ["a.md", "b.mdx", "c.ts"]],
    ["grid", ["a.rb", "b.rb", "c.ts"]],
    ["grid", ["run.sh"]],
    ["grid", []],
    ["grid", [".gitignore", "Makefile"]],
  ])("makes %s out of %j", (kind, files) => {
    expect(kindOf(files)).toBe(kind);
  });

  it("does not count the folders that only say how it is made", () => {
    expect(kindOf([".agents/a.py", ".github/b.py", "src/c.swift"])).toBe(
      "crystal-garden",
    );
  });
});

describe("isUnwritten", () => {
  it.each([
    ["pnpm-lock.yaml", true],
    ["sub/Cargo.lock", true],
    ["node_modules/a/index.js", true],
    ["web/vendor/a.js", true],
    ["app.min.js", true],
    ["api/user.pb.go", true],
    ["src/lock.ts", false],
    ["src/vendor.ts", false],
  ])("judges %s as %s", (file, expected) => {
    expect(isUnwritten(file)).toBe(expected);
  });
});

describe("planDistricts", () => {
  it("numbers folders by name and shares the last district", () => {
    const plan = planDistricts(["web/a", "web/b", "src/a", "README.md"]);
    expect(plan.sizes).toEqual([1, 2, 1]);
    expect(["src/x", "web/x", "README.md", "gone/x"].map(plan.of)).toEqual([
      0, 1, 2, 2,
    ]);
  });

  it("keeps the largest folders when there are too many", () => {
    const files = Array.from({ length: 14 }, (_, folder) =>
      Array.from(
        { length: folder + 1 },
        (_unused, n) => `f${String(folder)}/${String(n)}`,
      ),
    ).flat();
    const plan = planDistricts(files);
    expect(plan.sizes).toHaveLength(MAX_DISTRICTS);
    // The three smallest folders, with 1, 2 and 3 files, share the last one.
    expect(plan.sizes.at(-1)).toBe(6);
    expect(plan.of("f0/a")).toBe(MAX_DISTRICTS - 1);
  });

  it("gives an empty repository its shared district", () => {
    expect(planDistricts([]).sizes).toEqual([0]);
  });
});

describe("reportIsland", () => {
  const change = (file: string, from?: string) => ({
    file,
    from,
    added: 1,
    removed: 0,
  });
  const files = ["src/a.ts", "src/b.ts"];
  const { first: report, pending } = reportIsland(
    { folder: "/home/me/secret/lantern", name: "lantern" },
    {
      files,
      commits: [
        { at: 1, changes: [change("src/a.ts"), change("pnpm-lock.yaml")] },
        { at: 2, changes: [change("src/b.ts", "src/a.ts"), change("src/c.ts")] },
        { at: 3, changes: [change("yarn.lock")] },
      ],
    },
  );

  it("counts a file as fresh once, also after it moved", () => {
    expect(report.commits).toEqual([
      { at: 1, touches: [{ district: 0, files: 1, fresh: 1, added: 1, removed: 0 }] },
      { at: 2, touches: [{ district: 0, files: 2, fresh: 1, added: 2, removed: 0 }] },
      { at: 3, touches: [] },
    ]);
  });

  it("says that uncommitted change is unknown", () => {
    expect(report.pending).toBeNull();
    expect(pending(undefined)).toBeNull();
  });

  it("keeps an amount unknown when one file of a district was not counted", () => {
    expect(
      pending([change("src/a.ts"), { ...change("src/new.ts"), added: null }]),
    ).toEqual([{ district: 0, files: 2, fresh: 1, added: null, removed: 0 }]);
  });

  it("keeps the folder to itself", () => {
    expect(JSON.stringify(report)).not.toContain("secret");
  });
});

describe("reportNavigator", () => {
  const spots: Readonly<Record<string, Spot>> = {
    "/a": { island: 0, district: null },
    "/a/x": { island: 0, district: 2 },
    "/b/x": { island: 1, district: 3 },
  };
  const record = (at: number, more: Partial<AgentRecord> = {}): AgentRecord => ({
    at,
    cwd: undefined,
    actions: [],
    reply: undefined,
    small: undefined,
    ...more,
  });
  const write = (path: string) => ({
    act: "write" as const,
    target: { kind: "file" as const, path },
  });
  const report = (recent: AgentRecord[], edges: AgentRecord[] = []) =>
    reportNavigator(
      { id: "session", small: false, recent, edges },
      ({ path }) => spots[path],
    );

  it("stands on the island of its latest work and keeps only that work", () => {
    const made = report([
      record(1, { cwd: "/a", actions: [write("/a/x")] }),
      record(2, { actions: [write("/b/x"), write("/unknown")] }),
      record(3, { actions: [{ act: "search", target: undefined }] }),
    ]);
    expect(made).toMatchObject({
      island: 1,
      lastAt: 3,
      cues: [
        { at: 2, act: "write", district: 3 },
        { at: 3, act: "search", district: null },
      ],
    });
  });

  it("falls back to its folder, wherever that was recorded", () => {
    expect(report([record(5)], [record(1, { cwd: "/a" })])).toMatchObject({
      island: 0,
      cues: [],
    });
  });

  it("tells replies apart, however often their start and end are said", () => {
    const edges = [record(0, { cwd: "/a" })];
    const running = (at: number) => record(at, { reply: "running" });
    const ended = (at: number) => record(at, { reply: "ended" });
    expect(report([ended(1), record(2)], edges)?.replies).toEqual([{ from: 1, to: 1 }]);
    expect(
      report([running(1), running(2), ended(3), ended(4), running(5)], edges)?.replies,
    ).toEqual([
      { from: 1, to: 3 },
      { from: 5, to: null },
    ]);
  });

  it("is absent without a recent record or without an island", () => {
    expect(report([], [record(1, { cwd: "/a" })])).toBeUndefined();
    expect(report([record(1, { cwd: "/unknown" })])).toBeUndefined();
  });
});

describe("mapLimited", () => {
  it("keeps the order and never runs more than the limit", async () => {
    let running = 0;
    let most = 0;
    const doubled = await mapLimited([3, 1, 2, 5], 2, async (n) => {
      running += 1;
      most = Math.max(most, running);
      for (let i = 0; i < n; i += 1) await Promise.resolve();
      running -= 1;
      return n * 2;
    });
    expect(doubled).toEqual([6, 2, 4, 10]);
    expect(most).toBe(2);
  });

  it("does nothing for nothing", async () => {
    expect(await mapLimited([], 4, () => Promise.resolve(1))).toEqual([]);
  });
});
