// Stray characters from another script in a model's answer (a Qwen model drifts into Chinese mid-sentence, and into Russian
// letters when the user writes Ukrainian). Fixed after the fact, deterministically, because a prompt rule only lowers the odds.
const CJK = /[⺀-⿟　-〿぀-ヿ㐀-䶿一-鿿가-힯＀-￯]+/g
const UKRAINIAN = /[іїєґІЇЄҐ]/
const RUSSIAN_ONLY: Record<string, string> = { ы: "и", Ы: "И", э: "е", Э: "Е", ё: "е", Ё: "Е", ъ: "", Ъ: "" }

export function cleanLanguage(text: string): string {
  const cjk = text.match(CJK)?.join("").length ?? 0
  const letters = text.match(/\p{L}/gu)?.length ?? 0
  // Chinese is only stripped from text that is mostly something else: a user who writes Chinese keeps it.
  let out = cjk > 0 && cjk < letters * 0.1 ? text.replace(CJK, "").replace(/ {2,}/g, " ").replace(/ +([,.;:)])/g, "$1") : text
  // ы, э, ё, ъ do not exist in Ukrainian: in Ukrainian text they are a slip into Russian.
  if (UKRAINIAN.test(out)) out = out.replace(/[ыЫэЭёЁъЪ]/g, (c) => RUSSIAN_ONLY[c]!)
  return out
}

// ---- и instead of і ---------------------------------------------------------------------------------------------------------
// The model writes Russian-looking spelling in Ukrainian words ("украинською", "архитектура", a lone "и" for "і"). и is a real
// Ukrainian letter, so it cannot be swapped blindly: a word is touched only when the Ukrainian dictionary rejects it AND
// the same word with some и turned into і is accepted. Words the dictionary does not know at all (Qdrant, "інстанс") stay.
const WORD = /[\u0400-\u04FF][\u0400-\u04FF'\u2019\u02BC-]*/g
const CODE = /(```[\s\S]*?```|`[^`\n]*`|https?:\/\/\S+)/g

export function fixI(text: string, correct: (word: string) => boolean): string {
  return text
    .split(CODE)
    .map((part, i) => (i % 2 === 1 ? part : part.replace(WORD, (word) => fixWord(word, correct))))
    .join("")
}

// Ukrainian IT slang that is NOT a spelling slip but would be "corrected" into a different real word: реплики (replicas) -> репліки (remarks).
const KEEP = /^(реплик)/i

function fixWord(word: string, correct: (word: string) => boolean): string {
  if (!/[иИ]/.test(word) || correct(word) || KEEP.test(word)) return word
  const at = [...word].flatMap((c, i) => (c === "и" || c === "И" ? [i] : []))
  if (at.length > 4) return word
  // each и may stay, become і, or become ї ("украинською" -> "українською"); fewest changes first
  const options = Array.from({ length: 3 ** at.length }, (_, n) => at.map((_, k) => Math.floor(n / 3 ** k) % 3)).filter((o) => o.some(Boolean))
  for (const pick of options.sort((x, y) => x.filter(Boolean).length - y.filter(Boolean).length)) {
    const chars = [...word]
    at.forEach((index, k) => {
      const upper = chars[index] === "И"
      if (pick[k] === 1) chars[index] = upper ? "І" : "і"
      if (pick[k] === 2) chars[index] = upper ? "Ї" : "ї"
    })
    if (correct(chars.join(""))) return chars.join("")
  }
  return word
}
