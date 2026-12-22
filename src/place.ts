/** Extensions, and a few whole file names, of each language that has its own colour. */
const LANGUAGES = {
  typescript: "ts tsx mts cts",
  javascript: "js jsx mjs cjs",
  python: "py pyi ipynb",
  rust: "rs",
  go: "go",
  swift: "swift",
  kotlin: "kt kts",
  java: "java",
  csharp: "cs",
  cpp: "c h cc cpp cxx hpp hh m mm",
  ruby: "rb rake gemfile rakefile",
  php: "php",
  dart: "dart",
  shell: "sh bash zsh fish ps1 dockerfile makefile justfile",
  css: "css scss sass less",
  html: "html htm",
  vue: "vue",
  svelte: "svelte",
  sql: "sql",
  lua: "lua",
  elixir: "ex exs",
  haskell: "hs",
  scala: "scala",
  zig: "zig",
  r: "r rmd",
  markdown: "md mdx markdown",
  data: "json jsonc json5 yaml yml toml csv xml",
} as const;

export type Language = keyof typeof LANGUAGES | "other";

const BY_ENDING: ReadonlyMap<string, Language> = new Map(
  Object.entries(LANGUAGES).flatMap(([language, endings]) =>
    endings.split(" ").map((ending) => [ending, language as Language] as const),
  ),
);

/** The language of a file, going by its name alone. */
export function languageOf(file: string): Language {
  const name = file.slice(file.lastIndexOf("/") + 1).toLowerCase();
  return BY_ENDING.get(name.slice(name.lastIndexOf(".") + 1)) ?? "other";
}

/** Endings, and a few whole names, of the files in a language. */
export function endingsOf(language: Language): readonly string[] {
  return language === "other" ? [] : LANGUAGES[language].split(" ");
}

/** What a file is for. */
export type Role = "code" | "test" | "docs" | "settings";

/** The role of a file, going by its path alone. */
export function roleOf(file: string): Role {
  const name = file.slice(file.lastIndexOf("/") + 1);
  const language = languageOf(file);
  if (language === "markdown") return "docs";
  const isTest =
    /(?:^|\/)(?:tests?|__tests__|specs?|e2e|\w+Tests)\//.test(file) ||
    /[._-](?:test|spec)\.\w+$|^test_.*\.py$|[a-z]Tests?\.\w+$/.test(name);
  if (isTest) return "test";
  if (/(?:^|\/)docs?\//i.test(file)) return "docs";
  const isSetting =
    language === "data" || name.startsWith(".") || /\.config\.\w+$/.test(name);
  return isSetting ? "settings" : "code";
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
