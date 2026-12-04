#!/usr/bin/env bun
// bun brain/script/dataset.ts snapshot [label]   record a version of what the memory holds and how it is searched
// bun brain/script/dataset.ts list               the versions
// bun brain/script/dataset.ts diff <from> <to>   what changed between two of them (row by row, never the text)
import { openStore } from "../tool/_shared/store/incidents"
import { diff, renderDiff, snapshot, versions } from "../tool/_shared/dataset"

if (import.meta.main) {
  const [command, a, b] = process.argv.slice(2)
  const db = openStore().db
  if (command === "snapshot") {
    const v = snapshot(db, a ?? "")
    console.log(`version ${v.id} ${v.content_hash} ${Object.entries(v.counts).map(([k, n]) => `${n} ${k}`).join(", ")} | embeddings ${v.config.embedding_model}/${v.config.embedding_dims} | ttl gold ${v.config.gold_ttl_days}d silver ${v.config.silver_ttl_days}d`)
  } else if (command === "list") {
    for (const v of versions(db)) console.log(`${String(v.id).padStart(3)}  ${v.ts.slice(0, 19)}Z  ${v.content_hash}  ${v.label || "-"}  ${Object.entries(v.counts).map(([k, n]) => `${n} ${k}`).join(", ")}`)
  } else if (command === "diff" && a && b) {
    console.log(renderDiff(diff(db, Number(a), Number(b)), Number(a), Number(b)))
  } else {
    console.error("usage: dataset.ts snapshot [label] | list | diff <from> <to>")
    process.exit(2)
  }
}
