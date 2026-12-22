import type { Language } from "./place.js";

/**
 * How a line looks on which a function begins. These are POSIX extended
 * expressions, because Git does the matching: `\b`, `\s` and lookahead are not in
 * all of its builds. The result is an estimate, not a parse.
 */
interface Pattern {
  readonly languages: readonly Language[];
  /** Surely a function. */
  readonly sure?: string;
  /** A function unless a keyword such as `if` stands in the place of its name. */
  readonly likely?: string;
}

const S = "[[:space:]]";
const WORD = "[[:alnum:]_$]+";

const SCRIPT_METHOD =
  `^${S}+((public|private|protected|static|async|override|get|set)${S}+)*` +
  `[#*]?${WORD}${S}*(<[^>]*>)?\\([^;]*\\)${S}*(:[^;=]+)?\\{${S}*$`;

const MODIFIERS =
  "public|private|protected|internal|static|final|abstract|override|virtual|async|" +
  "synchronized|native|sealed|default|partial|unsafe";

export const PATTERNS: readonly Pattern[] = [
  {
    languages: ["typescript", "javascript", "vue", "svelte"],
    sure:
      `(^|[^[:alnum:]_$.'"\`])function(${S}|[*])*(${WORD})?${S}*[(<]|` +
      `(const|let|var)${S}+${WORD}[^=]*=${S}*(async${S}*)?(<[^>]*>)?` +
      `(\\([^()]*\\)[^=()]*|${WORD}${S}*)=>`,
    likely: SCRIPT_METHOD,
  },
  { languages: ["python"], sure: `^${S}*(async${S}+)?def${S}+${WORD}` },
  { languages: ["ruby"], sure: `^${S}*def${S}+[[:alnum:]_]` },
  {
    languages: ["rust"],
    sure:
      `^${S}*(pub(\\([^)]*\\))?${S}+)?` +
      `((const|async|unsafe|default|extern(${S}+"[^"]*")?)${S}+)*fn${S}+${WORD}`,
  },
  { languages: ["go"], sure: `^func(${S}|\\()` },
  {
    languages: ["swift"],
    sure: `^${S}*([@[:alnum:]_()]+${S}+)*(func${S}+|init[?!]?${S}*[(<])`,
  },
  { languages: ["kotlin"], sure: `^${S}*([@[:alnum:]_]+${S}+)*fun(${S}|<)` },
  {
    languages: ["java", "csharp"],
    likely:
      `^${S}*((${MODIFIERS})${S}+)+[][[:alnum:]_<>,.?[:space:]]*` +
      `[[:alnum:]_]+${S}*\\([^;=]*$`,
  },
  {
    languages: ["cpp"],
    likely:
      `^[[:alpha:]_][^;=(]*[[:space:]*&][[:alnum:]_:~]+${S}*\\([^;]*$|` +
      `^[-+]${S}*\\([^;]*$`,
  },
  {
    languages: ["dart"],
    likely:
      `^${S}*[[:alnum:]_<>?,[:space:]]*[[:alnum:]_]+${S}*\\([^;=]*\\)${S}*` +
      `(async[*]?${S}*)?(\\{|=>)`,
  },
  { languages: ["php"], sure: `function${S}+&?${WORD}${S}*\\(` },
  {
    languages: ["shell"],
    sure: `^${S}*(function${S}+[[:alnum:]_:-]+|[[:alnum:]_:-]+${S}*\\(\\))`,
  },
  { languages: ["lua"], sure: `(^|[^[:alnum:]_])function(${S}|\\()` },
  { languages: ["elixir"], sure: `^${S}*defp?${S}+[[:alnum:]_]` },
  { languages: ["scala"], sure: `(^|${S})def${S}+[[:alnum:]_]` },
  { languages: ["zig"], sure: `(^|${S})fn${S}+${WORD}` },
  { languages: ["r"], sure: `(<-|=)${S}*function${S}*\\(` },
  // A function without a signature is rare enough.
  { languages: ["haskell"], sure: `^[[:lower:]_][[:alnum:]_']*${S}*::` },
];

const KEYWORD =
  `^${S}*([})]${S}*)?` +
  "(if|for|foreach|while|switch|catch|with|return|else|do|try|using|lock|fixed|" +
  "new|await|throw|case|typedef|struct|class|enum|namespace|assert)" +
  "([^[:alnum:]_]|$)";

/** The pattern as arguments of `git grep`. */
export function expressionOf({ sure, likely }: Pattern): string[] {
  const parts = sure === undefined ? [] : ["-e", sure];
  if (likely === undefined) return parts;
  const guarded = ["(", "-e", likely, "--and", "--not", "-e", KEYWORD, ")"];
  return parts.length === 0 ? guarded : [...parts, "--or", ...guarded];
}
