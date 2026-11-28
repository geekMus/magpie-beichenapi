import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { CATALOG } from "../models.catalog.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")

test("the committed catalogue is exactly what the saved reply generates", () => {
  // --check exits non-zero when models.catalog.mjs is not what the script makes
  // of test/fixtures/channels.json: the table is generated, never hand-edited.
  execFileSync(process.execPath, ["scripts/sync-catalog.mjs", "--file", "test/fixtures/channels.json", "--check"], {
    cwd: ROOT,
    stdio: "pipe",
  })
})

test("the catalogue carries what the station's channels page says", () => {
  assert.equal(CATALOG["gpt-image-2"].makes, "image")
  assert.equal(CATALOG["gpt-image-2"].platform, "openai")
  assert.equal(CATALOG["claude-opus-5-5"].makes, "text")
  assert.deepEqual(CATALOG["gemini-4-argon"].in, ["image", "pdf", "audio"])
  assert.deepEqual(CATALOG["claude-opus-5-5"].in, ["image", "pdf"])
  assert.deepEqual(CATALOG["kimi-k3"].in, [])
  assert.equal(CATALOG["grok-4.7"].platform, "grok")
  // The key is the id lower-cased for lookup; the entry keeps the station's
  // own spelling, which is GTA6 — a name its owner chose, not a mistake.
  assert.equal(CATALOG["gta6"].id, "GTA6")
  assert.equal(CATALOG["gta6"].channel, "OpenAI")
})

test("a model the station serves on two channels keeps the first listing", () => {
  assert.equal(CATALOG["deepseek-v4-pro"].channel, "GM1-DS/Minimax")
})
