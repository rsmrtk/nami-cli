#!/usr/bin/env bun
// Checks the hash chain of an audit trail:  bun brain/script/audit-verify.ts [path to audit.jsonl]   (default: ./.naki/audit.jsonl)
import path from "node:path"
import { verifyAudit } from "../tool/_shared/audit"

const file = process.argv[2] ?? path.join(process.cwd(), ".naki", "audit.jsonl")
try {
  const r = verifyAudit(file)
  console.log(r.ok ? `ok: ${r.entries} entries, ${r.chained} chained (${r.entries - r.chained} written before the chain existed)` : `BROKEN at line ${r.brokenAt}: ${r.why}`)
  process.exit(r.ok ? 0 : 1)
} catch (error) {
  console.error(`cannot read ${file}: ${(error as Error).message}`)
  process.exit(2)
}
