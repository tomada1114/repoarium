import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { isolatedGitEnv } from "../scripts/lib/git-env.mjs";
import { PATTERNS } from "../src/functions.js";
import { countFunctions } from "../src/git.js";
import { languageOf } from "../src/place.js";

/** Lines that begin a function, and lines that only look like it. */
const SAMPLES: readonly { file: string; yes: string[]; no: string[] }[] = [
  {
    file: "src/a.ts",
    yes: [
      "export async function read<T>(a: T): Promise<void> {",
      "function* walk() {",
      "const add = (a: number, b: number): number => a + b;",
      "export const twice = async (a) => {",
      "let one = a => a;",
      "  private async load(id: string): Promise<void> {",
      "  constructor(private readonly a: string) {",
      "  get size() {",
      "  #hidden() {",
    ],
    no: [
      "  if (ready) {",
      "  for (const a of b) {",
      "  } else if (a) {",
      "  switch (kind) {",
      "  while (open()) {",
      "  } catch (error) {",
      "  return call(a);",
      "  call(a, b);",
      "const total = add(1, 2);",
      "const functional = 1;",
    ],
  },
  { file: "b.jsx", yes: ["export default function App() {"], no: ["  <App />"] },
  {
    file: "c.vue",
    yes: ["function open() {", "  mounted() {"],
    no: ['<a v-if="open(a)">'],
  },
  {
    file: "deep/er/d.py",
    yes: ["def a():", "    async def b(self) -> None:"],
    no: ["default = 1", "class A:", "x = lambda: 1"],
  },
  { file: "e.rb", yes: ["def a", "  def self.b(c)"], no: ["define :x"] },
  {
    file: "f.rs",
    yes: [
      "fn a() {",
      "    pub(crate) async fn b<T>(c: T) -> u8 {",
      "pub const fn d() {",
    ],
    no: ["let f: fn(u8) = a;", "struct Fn;"],
  },
  {
    file: "g.go",
    yes: ["func main() {", "func (s *Server) Run(a int) error {"],
    no: ["type F func(int)", "\tgo func() {"],
  },
  {
    file: "h.swift",
    yes: ["func a() {", "    @objc private func b(_ c: Int) {", "    init(a: Int) {"],
    no: ["let function = 1", "self.init(a)"],
  },
  { file: "i.kt", yes: ["fun a() = 1", "    override fun b() {"], no: ["funny()"] },
  {
    file: "J.java",
    yes: [
      "    public static void main(String[] args) {",
      "    private Map<String, List<A>> b() {",
    ],
    no: ["    private int a = b(1);", "        run(a);", "public class J {"],
  },
  {
    file: "k.c",
    yes: ["int main(void) {", "static char *name(int a)", "- (void)load {"],
    no: ["int add(int a, int b);", "  if (a) {", "#define A(b) b"],
  },
  { file: "l.php", yes: ["  public function a() {"], no: ["  $a = b();"] },
  { file: "m.dart", yes: ["  void a(int b) {", "int c() => 1;"], no: ["  a(1);"] },
  { file: "n.sh", yes: ["a() {", "function b {"], no: ['echo "$(a)"'] },
  { file: "Makefile", yes: [], no: ["all: build"] },
  { file: "o.lua", yes: ["local function a()", "b = function()"], no: ["a()"] },
  { file: "p.ex", yes: ["  def a(b) do", "  defp c, do: 1"], no: ["defmodule A do"] },
  { file: "q.scala", yes: ["  def a: Int = 1"], no: ["val a = 1"] },
  { file: "r.zig", yes: ["pub fn a() void {"], no: ["const a = 1;"] },
  { file: "s.r", yes: ["a <- function(b) {"], no: ["a(1)"] },
  { file: "t.hs", yes: ["add :: Int -> Int"], no: ["add a = a"] },
  { file: "README.md", yes: [], no: ["function a() {"] },
];

const ALL = new Set(SAMPLES.map(({ file }) => languageOf(file)));
let repo: string;

beforeAll(() => {
  repo = mkdtempSync(path.join(tmpdir(), "repoarium-functions-"));
  const git = (...args: string[]): void => {
    execFileSync("git", args, { cwd: repo, env: isolatedGitEnv(), stdio: "ignore" });
  };
  for (const { file, yes, no } of SAMPLES) {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), `${[...yes, ...no].join("\n")}\n`);
  }
  git("init", "-q");
  git("add", "-A");
  git("-c", "user.name=a", "-c", "user.email=a@example.com", "commit", "-qm", "a");
  writeFileSync(path.join(repo, "new.py"), "def uncommitted(): pass\n");
});

afterAll(() => {
  rmSync(repo, { recursive: true, force: true });
});

describe("countFunctions", () => {
  it("counts the beginnings of functions in each language, and nothing else", async () => {
    const counts = await countFunctions({ top: repo }, ALL);
    for (const { file, yes } of SAMPLES) {
      expect([file, counts.get(file) ?? 0]).toEqual([file, yes.length]);
    }
    expect(counts.has("new.py")).toBe(false);
  });

  it("looks only at the languages that occur", async () => {
    const counts = await countFunctions({ top: repo }, new Set(["python"]));
    expect([...counts.keys()]).toEqual(["deep/er/d.py"]);
  });

  it("has a sample for each pattern", () => {
    for (const { languages } of PATTERNS) {
      expect(languages.some((language) => ALL.has(language))).toBe(true);
    }
  });
});
