import type { Language } from "../../../src/place.js";
import { hash } from "./maths.js";

/** What people see before them when they hear the name, a little calmer. */
export const LANGUAGE_COLOURS: Readonly<Record<Language, number>> = {
  typescript: 0x3f86d8,
  javascript: 0xf0d548,
  python: 0x4a9fc4,
  rust: 0xd98a5f,
  go: 0x35bfdc,
  swift: 0xf0683f,
  kotlin: 0xa274f0,
  java: 0xc98a3c,
  csharp: 0x55a845,
  cpp: 0xe0608f,
  ruby: 0xc8403c,
  php: 0x7d86c0,
  dart: 0x2fb5b0,
  shell: 0x8fd95a,
  css: 0x8a5fc8,
  html: 0xe86a3e,
  vue: 0x4fc08d,
  svelte: 0xf0562c,
  sql: 0xd9a03a,
  lua: 0x4a55c8,
  elixir: 0x8a6aa8,
  haskell: 0x7a6aa6,
  scala: 0xd04a4a,
  zig: 0xeca23c,
  r: 0x4a8fe0,
  markdown: 0xe9dfc6,
  data: 0x6f83a8,
  other: 0x8497b8,
};

/** How a language is written, where that is not its key with a capital letter. */
const NAMES: Partial<Record<Language, string>> = {
  typescript: "TypeScript",
  javascript: "JavaScript",
  csharp: "C#",
  cpp: "C/C++",
  php: "PHP",
  css: "CSS",
  html: "HTML",
  sql: "SQL",
  data: "JSON/YAML",
};

export function nameOf(language: Language): string {
  return NAMES[language] ?? language.charAt(0).toUpperCase() + language.slice(1);
}

/** Shades of one mood, given to columns without regard to their language. */
const SHADES = {
  ice: [0x5fb4e8, 0x86d0f0, 0x4a8fd0, 0xb4e0f4],
  ember: [0xe8804a, 0xf0a85a, 0xc85f4a, 0xf4cc8c],
  moss: [0x5fb080, 0x8cc878, 0x489078, 0xc0dc9c],
  stone: [0xa8b0c0, 0xc8ced8, 0x8890a4, 0xe4e8f0],
} as const;

export type Palette = "languages" | keyof typeof SHADES;

export const PALETTES: readonly Palette[] = [
  "languages",
  "ice",
  "ember",
  "moss",
  "stone",
];

export function colourOf(palette: Palette, language: Language, seed: number): number {
  if (palette === "languages") return LANGUAGE_COLOURS[language];
  const shades = SHADES[palette];
  return shades[Math.floor(hash(seed, 5) * shades.length)] ?? shades[0];
}
