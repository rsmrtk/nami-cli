import type { Database } from "bun:sqlite"
import { createHash } from "node:crypto"

// Dataset versions. A retrieval result can only be reproduced, or a regression explained, if you know what the memory held and how it was searched at the time. A version is a content hash of what is
// stored (knowledge, incidents, findings: ids and content hashes, never the text) together with the configuration that shapes retrieval (embedding model and dimensions, chunk size, how fast notes age),
// plus a manifest of what each id hashed to, so two versions can be compared row by row. Nothing is deleted by taking one: they are append-only snapshots, and a knowledge change is undone by a status
// transition (rejected, deprecated) rather than by erasing the record, so the original is always there.
export type Config = { schema_version: number; embedding_model: string; embedding_dims: number; chunk_max: number; gold_ttl_days: number; silver_ttl_days: number }
export type Version = { id: number; ts: string; label: string; content_hash: string; config: Config; counts: Record<string, number> }
export type Diff = { added: string[]; removed: string[]; changed: string[]; config_changed: string[]; same: boolean }

const h = (text: unknown) => createHash("sha256").update(String(text ?? "")).digest("hex").slice(0, 16)

export function ensureSchema(db: Database) {
  db.exec(`CREATE TABLE IF NOT EXISTS dataset_version (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', content_hash TEXT NOT NULL, config TEXT NOT NULL, counts TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS dataset_manifest (version_id INTEGER NOT NULL REFERENCES dataset_version(id), kind TEXT NOT NULL, ref TEXT NOT NULL, hash TEXT NOT NULL, PRIMARY KEY (version_id, kind, ref));`)
}

const has = (db: Database, table: string) => !!db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)

/** What is stored now, as `kind:ref -> content hash`. Only tables that exist are read (a fresh memory has no findings table yet). */
export function manifest(db: Database): Map<string, string> {
  const out = new Map<string, string>()
  if (has(db, "knowledge"))
    for (const r of db.query("SELECT id, tier, text_hash, confirmed_by FROM knowledge ORDER BY id").all() as { id: string; tier: string; text_hash: string; confirmed_by: string }[]) out.set(`knowledge:${r.id}`, h(`${r.tier}|${r.text_hash}|${r.confirmed_by}`))
  if (has(db, "incident"))
    for (const r of db.query("SELECT id, status, confirmed, root_cause, summary FROM incident ORDER BY id").all() as { id: string; status: string; confirmed: number; root_cause: string; summary: string }[]) out.set(`incident:${r.id}`, h(`${r.status}|${r.confirmed}|${h(r.root_cause)}|${h(r.summary)}`))
  if (has(db, "finding"))
    for (const r of db.query("SELECT id, status, claim, evidence FROM finding ORDER BY id").all() as { id: string; status: string; claim: string; evidence: string }[]) out.set(`finding:${r.id}`, h(`${r.status}|${h(r.claim)}|${h(r.evidence)}`))
  return out
}

/** The retrieval configuration that is in force: read from the environment and the vectors that exist, so a version records what a query would have been answered with. */
export function currentConfig(db: Database, env: Record<string, string | undefined> = process.env): Config {
  const vec = has(db, "incident_vec") ? (db.query("SELECT model, dims FROM incident_vec ORDER BY ts DESC LIMIT 1").get() as { model: string; dims: number } | null) : null
  const migration = has(db, "schema_migration") ? ((db.query("SELECT MAX(version) AS v FROM schema_migration").get() as { v: number | null }).v ?? 0) : 0
  return {
    schema_version: migration,
    embedding_model: vec?.model ?? "none",
    embedding_dims: vec?.dims ?? 0,
    chunk_max: 700,
    gold_ttl_days: Number(env.HM_GOLD_TTL_DAYS ?? 180),
    silver_ttl_days: Number(env.HM_SILVER_TTL_DAYS ?? 14),
  }
}

export function snapshot(db: Database, label = "", now = new Date(), env: Record<string, string | undefined> = process.env): Version {
  ensureSchema(db)
  const m = manifest(db)
  const config = currentConfig(db, env)
  const counts: Record<string, number> = {}
  for (const key of m.keys()) counts[key.split(":")[0]!] = (counts[key.split(":")[0]!] ?? 0) + 1
  const content_hash = h(JSON.stringify([...m].sort(([a], [b]) => a.localeCompare(b))) + JSON.stringify(config))
  const r = db.query("INSERT INTO dataset_version (ts, label, content_hash, config, counts) VALUES (?,?,?,?,?)").run(now.toISOString(), label, content_hash, JSON.stringify(config), JSON.stringify(counts))
  const id = Number(r.lastInsertRowid)
  const insert = db.query("INSERT INTO dataset_manifest (version_id, kind, ref, hash) VALUES (?,?,?,?)")
  db.transaction(() => {
    for (const [key, hash] of m) insert.run(id, key.split(":")[0]!, key.slice(key.indexOf(":") + 1), hash)
  })()
  return { id, ts: now.toISOString(), label, content_hash, config, counts }
}

export function versions(db: Database): Version[] {
  ensureSchema(db)
  return (db.query("SELECT * FROM dataset_version ORDER BY id").all() as Record<string, string>[]).map((r) => ({ id: Number(r.id), ts: r.ts!, label: r.label!, content_hash: r.content_hash!, config: JSON.parse(r.config!), counts: JSON.parse(r.counts!) }))
}

const manifestOf = (db: Database, id: number) => new Map((db.query("SELECT kind, ref, hash FROM dataset_manifest WHERE version_id = ?").all(id) as { kind: string; ref: string; hash: string }[]).map((r) => [`${r.kind}:${r.ref}`, r.hash]))

export function diff(db: Database, from: number, to: number): Diff {
  ensureSchema(db)
  const all = versions(db)
  const a = all.find((v) => v.id === from)
  const b = all.find((v) => v.id === to)
  if (!a || !b) throw new Error(`no dataset version ${!a ? from : to}`)
  const before = manifestOf(db, from)
  const after = manifestOf(db, to)
  const added = [...after.keys()].filter((k) => !before.has(k)).sort()
  const removed = [...before.keys()].filter((k) => !after.has(k)).sort()
  const changed = [...after.keys()].filter((k) => before.has(k) && before.get(k) !== after.get(k)).sort()
  const config_changed = (Object.keys(a.config) as (keyof Config)[]).filter((k) => a.config[k] !== b.config[k])
  return { added, removed, changed, config_changed, same: !added.length && !removed.length && !changed.length && !config_changed.length }
}

export function renderDiff(d: Diff, from: number, to: number): string {
  if (d.same) return `version ${from} and version ${to} hold the same content with the same retrieval configuration.`
  const part = (title: string, items: string[]) => (items.length ? `${title} (${items.length}): ${items.slice(0, 12).join(", ")}${items.length > 12 ? `, and ${items.length - 12} more` : ""}` : "")
  return [`version ${from} -> ${to}`, part("added", d.added), part("removed", d.removed), part("changed (confirmed, edited, re-tiered)", d.changed), d.config_changed.length ? `retrieval configuration changed: ${d.config_changed.join(", ")}` : ""].filter(Boolean).join("\n")
}
