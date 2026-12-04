import { Database } from "bun:sqlite"
import { expect, test } from "bun:test"
import { diff, manifest, renderDiff, snapshot, versions } from "../tool/_shared/dataset"
import { record } from "../tool/_shared/findings"

function memory() {
  const db = new Database(":memory:")
  db.exec(`CREATE TABLE knowledge (id TEXT PRIMARY KEY, tier TEXT, title TEXT, body TEXT, source TEXT, ref TEXT, text_hash TEXT, ts TEXT, confirmed_by TEXT, confirmed_at TEXT);
    CREATE TABLE incident (id TEXT PRIMARY KEY, status TEXT, confirmed INTEGER, root_cause TEXT, summary TEXT);
    CREATE TABLE schema_migration (version INTEGER PRIMARY KEY, applied_at TEXT);
    CREATE TABLE incident_vec (id TEXT, model TEXT, dims INTEGER, ts TEXT);
    INSERT INTO schema_migration VALUES (7, 'x');`)
  return db
}
const note = (db: Database, id: string, tier = "silver", hash = id) => db.query("INSERT INTO knowledge VALUES (?,?,?,?,?,?,?,?,?,?)").run(id, tier, "t", "b", "s", "r", hash, "2026-12-04", "", "")

test("a version records what is stored and how it is searched; an unchanged memory gives the same hash, a changed one a different hash", () => {
  const db = memory()
  note(db, "k1")
  db.query("INSERT INTO incident VALUES ('i1','open',0,'cause','sum')").run()
  const a = snapshot(db, "first", new Date("2026-12-04T10:00:00Z"), {})
  const b = snapshot(db, "again", new Date("2026-12-04T11:00:00Z"), {})
  expect(a.content_hash).toBe(b.content_hash)
  expect(a.counts).toEqual({ knowledge: 1, incident: 1 })
  expect(a.config).toMatchObject({ schema_version: 7, embedding_model: "none", chunk_max: 700, gold_ttl_days: 180, silver_ttl_days: 14 })
  note(db, "k2")
  expect(snapshot(db, "more", new Date(), {}).content_hash).not.toBe(a.content_hash)
  expect(versions(db).map((v) => v.label)).toEqual(["first", "again", "more"])
})

test("the diff names what was added, removed, changed (confirmed, edited) and which retrieval setting moved, never the text", () => {
  const db = memory()
  note(db, "k1")
  note(db, "k2")
  db.query("INSERT INTO incident VALUES ('i1','open',0,'cause','sum')").run()
  const v1 = snapshot(db, "before", new Date(), {})
  db.query("UPDATE knowledge SET tier = 'gold', confirmed_by = 'me' WHERE id = 'k1'").run() // confirmed
  db.query("DELETE FROM knowledge WHERE id = 'k2'").run()
  note(db, "k3")
  db.query("UPDATE incident SET root_cause = 'a different cause' WHERE id = 'i1'").run()
  const v2 = snapshot(db, "after", new Date(), { HM_SILVER_TTL_DAYS: "30" })
  const d = diff(db, v1.id, v2.id)
  expect(d.added).toEqual(["knowledge:k3"])
  expect(d.removed).toEqual(["knowledge:k2"])
  expect(d.changed).toEqual(["incident:i1", "knowledge:k1"])
  expect(d.config_changed).toEqual(["silver_ttl_days"])
  const text = renderDiff(d, v1.id, v2.id)
  expect(text).toContain("added (1): knowledge:k3")
  expect(text).toContain("retrieval configuration changed: silver_ttl_days")
  expect(text).not.toContain("a different cause")
  expect(diff(db, v1.id, v1.id).same).toBe(true)
  expect(renderDiff(diff(db, v1.id, v1.id), 1, 1)).toContain("hold the same content")
  expect(() => diff(db, v1.id, 99)).toThrow("no dataset version 99")
})

test("the embedding model and dimensions in use are part of the version, and findings are included when the table exists", () => {
  const db = memory()
  db.query("INSERT INTO incident_vec VALUES ('v1','text-embedding-v3',1024,'2026-12-04')").run()
  expect(snapshot(db, "", new Date(), {}).config).toMatchObject({ embedding_model: "text-embedding-v3", embedding_dims: 1024 })
  expect(manifest(db).size).toBe(0)
  record(db, { session_id: "s", agent: "SRE" }, { subject: "Deployment/x", kind: "cause", claim: "a claim long enough", evidence: [{ type: "command", ref: "kubectl get pods" }] })
  expect([...manifest(db).keys()].some((k) => k.startsWith("finding:F-"))).toBe(true)
  expect(snapshot(db, "", new Date(), {}).counts).toEqual({ finding: 1 })
})
