import { describe, expect, it } from "vitest";

import { gitEnvironment, parseLog, type Change } from "../src/git.js";
import { isUnwritten, languageOf, roleOf } from "../src/place.js";
import { reportHistory } from "../src/snapshot.js";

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
  it("reads amounts, moves and binary files, in the order given", () => {
    const out = [
      "\u0001200",
      "\n3\t1\tsrc/new name.ts",
      "-\t-\tlogo.png",
      "0\t2\t",
      "old/a.ts",
      "日本/🙂.ts",
      "\u0001100",
      "",
    ].join("\0");
    expect(parseLog(out)).toEqual([
      {
        at: 200,
        changes: [
          { file: "src/new name.ts", from: undefined, added: 3, removed: 1 },
          { file: "logo.png", from: undefined, added: 0, removed: 0 },
          { file: "日本/🙂.ts", from: "old/a.ts", added: 0, removed: 2 },
        ],
      },
      { at: 100, changes: [] },
    ]);
  });

  it("gives nothing for nothing", () => {
    expect(parseLog("")).toEqual([]);
  });
});

describe("languageOf", () => {
  it.each([
    ["src/a.ts", "typescript"],
    ["A.JSX", "javascript"],
    ["deep/er/main.go", "go"],
    ["Dockerfile", "shell"],
    ["a.test.py", "python"],
    ["README.md", "markdown"],
    [".gitignore", "other"],
    ["LICENSE", "other"],
    ["", "other"],
  ])("takes %s for %s", (file, language) => {
    expect(languageOf(file)).toBe(language);
  });
});

describe("roleOf", () => {
  it.each([
    ["src/a.ts", "code"],
    ["src/latest/a.ts", "code"],
    ["src/contest.ts", "code"],
    ["tests/a.ts", "test"],
    ["src/a.test.tsx", "test"],
    ["pkg/a_test.go", "test"],
    ["app/test_a.py", "test"],
    ["AppTests/Launch.swift", "test"],
    ["src/UserTest.java", "test"],
    ["tests/README.md", "docs"],
    ["docs/theme.css", "docs"],
    ["package.json", "settings"],
    [".gitignore", "settings"],
    ["eslint.config.mjs", "settings"],
  ])("takes %s for %s", (file, role) => {
    expect(roleOf(file)).toBe(role);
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

describe("reportHistory", () => {
  const change = (file: string, added: number, removed = 0, from?: string): Change => ({
    file,
    from,
    added,
    removed,
  });
  const report = (...commits: { at: number; changes: Change[] }[]) =>
    reportHistory({ name: "lantern", commits: ["abc"] }, commits, new Map());

  it("numbers files and folders in order of appearance", () => {
    const { files, commits } = report(
      { at: 1, changes: [change("secret/a.ts", 5), change("README.md", 1)] },
      { at: 2, changes: [change("secret/b.css", 2, 3), change("secret/a.ts", 0, 4)] },
    );
    expect(files).toEqual([
      { folder: 0, language: "typescript", role: "code", functions: 0 },
      { folder: 1, language: "markdown", role: "docs", functions: 0 },
      { folder: 0, language: "css", role: "code", functions: 0 },
    ]);
    expect(commits).toEqual([
      {
        at: 1,
        changes: [
          [0, 5, 0],
          [1, 1, 0],
        ],
      },
      {
        at: 2,
        changes: [
          [2, 2, 3],
          [0, 0, 4],
        ],
      },
    ]);
  });

  it("keeps a file the same after it moved, also when nothing else changed", () => {
    const { files, commits } = report(
      { at: 1, changes: [change("a.ts", 5)] },
      { at: 2, changes: [change("src/b.ts", 0, 0, "a.ts")] },
      { at: 3, changes: [change("src/b.ts", 1)] },
    );
    expect(files).toHaveLength(1);
    expect(commits.map(({ changes }) => changes)).toEqual([
      [[0, 5, 0]],
      [],
      [[0, 1, 0]],
    ]);
  });

  it("counts functions for the path a file has now, and none once it is gone", () => {
    const { files } = reportHistory(
      { name: "x", commits: ["abc"] },
      [
        { at: 1, changes: [change("old.ts", 5), change("gone.ts", 5)] },
        { at: 2, changes: [change("new.ts", 1, 0, "old.ts")] },
      ],
      new Map([
        ["new.ts", 7],
        ["old.ts", 99],
        ["vendor/a.js", 40],
      ]),
    );
    expect(files.map(({ functions }) => functions)).toEqual([7, 0]);
  });

  it("leaves out what nobody wrote and what has no lines", () => {
    const { files, commits } = report({
      at: 1,
      changes: [change("yarn.lock", 900), change("logo.png", 0)],
    });
    expect(files).toEqual([]);
    expect(commits).toEqual([{ at: 1, changes: [] }]);
  });

  it("puts commits in order of time, whatever order Git gave them", () => {
    const made = report({ at: 9, changes: [] }, { at: 4, changes: [] });
    expect(made.commits.map(({ at }) => at)).toEqual([4, 9]);
  });

  it("takes the seed from the first commit alone, and no name leaves", () => {
    const commits = [{ at: 1, changes: [change("secret/a.ts", 1)] }];
    const one = reportHistory({ name: "x", commits: ["abc"] }, commits, new Map());
    const other = reportHistory(
      { name: "y", commits: ["abc", "def"] },
      commits,
      new Map(),
    );
    const stranger = reportHistory({ name: "x", commits: ["abd"] }, commits, new Map());
    expect(one.seed).toBe(other.seed);
    expect(one.seed).not.toBe(stranger.seed);
    expect(JSON.stringify(one)).not.toMatch(/secret|abc/);
  });
});
