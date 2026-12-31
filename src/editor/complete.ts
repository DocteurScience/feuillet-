// Propositions : :emoji: et langage après ```.
import { autocompletion, type CompletionContext, type CompletionResult } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import emojis from "markdown-it-emoji/lib/data/full.mjs";

const emojiOptions = Object.entries(emojis).map(([name, char]) => ({ label: `:${name}:`, displayLabel: `${char}  ${name}`, type: "emoji" }));
const langOptions = [
  { label: "mermaid", type: "lang" },
  ...languages.map((l) => ({ label: (l.alias.find((a) => /^[a-z]+$/.test(a)) ?? l.name).toLowerCase().replace(/\s+/g, "-"), detail: l.name, type: "lang" })),
];

function source(cx: CompletionContext): CompletionResult | null {
  const fence = cx.matchBefore(/^\s*(?:`{3,}|~{3,})[\w+#-]+/);
  if (fence) {
    const skip = /^\s*(?:`+|~+)/.exec(fence.text)![0].length;
    return { from: fence.from + skip, options: langOptions, validFor: /^[\w+#-]*$/ };
  }
  const word = cx.matchBefore(/(?:^|[\s(])?:[\w+-]{2,}/);
  if (!word) return null;
  const from = word.from + word.text.indexOf(":");
  for (let n = syntaxTree(cx.state).resolveInner(cx.pos, -1) as import("@lezer/common").SyntaxNode | null; n; n = n.parent)
    if (/Code|URL|Math|FrontMatter/.test(n.name)) return null;
  if (from > 0 && /[\w/]/.test(cx.state.sliceDoc(from - 1, from))) return null;
  return { from, options: emojiOptions, validFor: /^:[\w+-]*$/ };
}

export const completion = autocompletion({ override: [source], icons: false, activateOnTyping: true, maxRenderedOptions: 30 });
