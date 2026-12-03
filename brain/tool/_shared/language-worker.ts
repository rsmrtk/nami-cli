// Run by the language-guard plugin as a separate process: the Ukrainian dictionary takes ~3 s and ~600 MB to load, which must
// not sit inside nami itself. Reads one JSON per line {id,text} from stdin, answers {id,text} with и/і fixed.
import { readFileSync } from "node:fs"
import path from "node:path"
import nspell from "nspell"
import { cleanLanguage, fixI } from "./language"

const dir = path.dirname(require.resolve("dictionary-uk/package.json"))
const spell = nspell(readFileSync(path.join(dir, "index.aff")), readFileSync(path.join(dir, "index.dic")))
const correct = (word: string) => spell.correct(word)

process.stdout.write('{"ready":true}\n')
for await (const line of console) {
  if (!line.trim()) continue
  const job = JSON.parse(line) as { id: number; text: string }
  process.stdout.write(JSON.stringify({ id: job.id, text: fixI(cleanLanguage(job.text), correct) }) + "\n")
}
