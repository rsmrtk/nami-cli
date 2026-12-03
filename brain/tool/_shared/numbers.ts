// Checks done by code on the text of an answer that talks about money, because a prompt rule only lowers the odds that a
// wrong figure gets through. It never rewrites the answer: it finds what does not add up and says so under it.
// \b only knows ASCII letters, so the word end is spelled with a Unicode lookahead
const TOTAL = /^[\s*_`]*(разом|всього|підсумок|итого|total|sum)(?!\p{L})/iu

const MONEY = /\$\s?\d|\d[\d\s.,]*\s?(?:\$|USD\b|дол)/gi
export const moneyFigures = (text: string) => text.match(MONEY)?.length ?? 0

/** The number a table cell is about: after the last "=" if there is one, parentheses ignored, "k"/"тис" meaning thousands. */
export function cellNumber(cell: string): number | undefined {
  const tail = cell.includes("=") ? cell.slice(cell.lastIndexOf("=") + 1) : cell
  const plain = tail.replace(/\([^)]*\)/g, " ").replace(/[*_`]/g, "")
  const m = /(\d{1,3}(?:[\s ]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)\s*(k|тис)?(?![\p{L}\d])/iu.exec(plain)
  if (!m) return undefined
  const value = Number(m[1]!.replace(/[\s ]/g, "").replace(",", "."))
  return Number.isFinite(value) ? (m[2] ? value * 1000 : value) : undefined
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim())

/** Tables whose "total" row does not equal the sum of the rows above it (more than 3% off), one sentence per column. */
export function tableTotalIssues(text: string): string[] {
  const lines = text.split("\n")
  const issues: string[] = []
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i]!.trim().startsWith("|") || !/^\|?[\s:|-]+\|?$/.test(lines[i + 1] ?? "")) continue
    const header = cells(lines[i]!)
    const rows: string[][] = []
    for (let j = i + 2; j < lines.length && lines[j]!.trim().startsWith("|"); j++) rows.push(cells(lines[j]!))
    const total = rows.find((r) => TOTAL.test(r[0] ?? ""))
    if (!total) continue
    const body = rows.filter((r) => r !== total && !/^[\s*_`]*(вкладається|що|чи)(?!\p{L})/iu.test(r[0] ?? ""))
    for (let col = 1; col < header.length; col++) {
      const wanted = cellNumber(total[col] ?? "")
      const parts = body.map((r) => cellNumber(r[col] ?? "")).filter((n): n is number => n !== undefined)
      if (wanted === undefined || parts.length < 3 || parts.length < body.length - 1) continue
      const sum = parts.reduce((a, b) => a + b, 0)
      if (Math.abs(sum - wanted) / Math.max(wanted, 1) > 0.03) {
        issues.push(`колонка «${header[col]}»: рядки дають ${Math.round(sum).toLocaleString("en-US").replace(/,/g, " ")}, а підсумок у таблиці ${Math.round(wanted).toLocaleString("en-US").replace(/,/g, " ")}`)
      }
    }
  }
  return issues
}
