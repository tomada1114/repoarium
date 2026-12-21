/** The kinds of island in requirements section 3.1; `grid` is every other language. */
export type IslandKind =
  | "circuit-city"
  | "data-forest"
  | "foundry"
  | "crystal-garden"
  | "orbital-port"
  | "archive"
  | "grid";

/** Extensions of one language are joined by `+`. */
const LANGUAGES: Readonly<Record<Exclude<IslandKind, "archive">, string>> = {
  "circuit-city": "ts+tsx+mts+cts+js+jsx+mjs+cjs+vue+svelte+astro",
  "data-forest": "py+pyi+ipynb r+rmd",
  foundry: "rs c+h+cc+cpp+cxx+hpp+hh",
  "crystal-garden": "swift kt+kts dart",
  "orbital-port": "go java cs",
  grid: "rb php pl lua ex+exs erl hs ml scala clj zig nim jl gd",
};

interface Language {
  readonly name: string;
  readonly kind: IslandKind;
}

const BY_EXTENSION: ReadonlyMap<string, Language> = new Map(
  Object.entries(LANGUAGES).flatMap(([kind, languages]) =>
    languages
      .split(" ")
      .flatMap((name) =>
        name
          .split("+")
          .map((extension) => [extension, { name, kind: kind as IslandKind }] as const),
      ),
  ),
);

/** Code that accompanies a main language and only counts against prose. */
const SUPPORT = new Set("sh bash zsh fish ps1 html css scss sql tf".split(" "));
const PROSE = new Set(["md", "mdx", "markdown"]);

function extensionOf(file: string): string {
  const name = file.slice(file.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot < 1 ? "" : name.slice(dot + 1).toLowerCase();
}

/** The kind of island its files make: prose only when it outnumbers all code. */
export function kindOf(files: readonly string[]): IslandKind {
  const counts = new Map<Language["name"], { kind: IslandKind; files: number }>();
  let prose = 0;
  let code = 0;
  for (const file of files) {
    // `.github/`, `.agents/` and the like say how it is made, not what it is.
    if (/(?:^|\/)\.[^/]+\//.test(file)) continue;
    const extension = extensionOf(file);
    if (PROSE.has(extension)) prose += 1;
    if (SUPPORT.has(extension)) code += 1;
    const language = BY_EXTENSION.get(extension);
    if (language === undefined) continue;
    code += 1;
    const { name, kind } = language;
    counts.set(name, { kind, files: (counts.get(name)?.files ?? 0) + 1 });
  }
  if (prose > code) return "archive";
  const [first] = [...counts].sort(
    ([a, one], [b, other]) => other.files - one.files || (a < b ? -1 : 1),
  );
  return first?.[1].kind ?? "grid";
}

const LOCKFILES = new Set([
  "package-lock.json",
  "npm-shrinkwrap.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
  "cargo.lock",
  "poetry.lock",
  "uv.lock",
  "pipfile.lock",
  "gemfile.lock",
  "composer.lock",
  "podfile.lock",
  "package.resolved",
  "go.sum",
  "flake.lock",
  "deno.lock",
  "pubspec.lock",
]);

const UNWRITTEN_FOLDERS = new Set([
  "node_modules",
  "vendor",
  "third_party",
  "pods",
  "dist",
  "generated",
  "__generated__",
]);

/** A lockfile, a generated file or somebody else's code: nobody's own work. */
export function isUnwritten(file: string): boolean {
  const parts = file.toLowerCase().split("/");
  const name = parts.pop() ?? "";
  return (
    LOCKFILES.has(name) ||
    parts.some((part) => UNWRITTEN_FOLDERS.has(part)) ||
    /\.min\.(?:js|css)$|\.(?:generated|g)\.[a-z]+$|\.pb\.[a-z]+$|\.map$/.test(name)
  );
}

/** The most districts an island has, the shared one included. */
export const MAX_DISTRICTS = 12;

export interface DistrictPlan {
  /** Files in each district. The last district is the shared one, even when empty. */
  readonly sizes: readonly number[];
  /** District of a path inside the repository, written with `/`. */
  readonly of: (file: string) => number;
}

/** Turns top-level folders into numbered districts, so that no name has to leave. */
export function planDistricts(files: readonly string[]): DistrictPlan {
  const folders = new Map<string, number>();
  for (const file of files) {
    const slash = file.indexOf("/");
    if (slash < 1) continue;
    const folder = file.slice(0, slash);
    folders.set(folder, (folders.get(folder) ?? 0) + 1);
  }
  const byName = (a: string, b: string): number => (a < b ? -1 : 1);
  // Numbered by name, so that a district keeps its number while its size changes.
  const chosen = [...folders]
    .sort((a, b) => b[1] - a[1] || byName(a[0], b[0]))
    .slice(0, MAX_DISTRICTS - 1)
    .sort((a, b) => byName(a[0], b[0]));
  const numbers = new Map(chosen.map(([folder], index) => [folder, index]));
  const named = chosen.map(([, count]) => count);
  const shared = files.length - named.reduce((sum, count) => sum + count, 0);
  return {
    sizes: [...named, shared],
    of: (file) => {
      const slash = file.indexOf("/");
      return (
        (slash < 1 ? undefined : numbers.get(file.slice(0, slash))) ?? named.length
      );
    },
  };
}
