#!/usr/bin/env node
// sync-catalog.mjs builds the plugin's model catalogue from the relay's own
// channels reply: GET /api/v1/channels/available on a Beichen API station.
//
// That reply is the authority for what a model is: it lists every channel, the
// groups it serves and, per platform, the models it supports with their
// pricing. "billing_mode": "image" is a model the station bills per image, and
// every other mode is one it bills per token — a chat model. No model id is
// written by hand anywhere: this script derives the whole table, so a model the
// station adds or drops reaches the plugin on the next run.
//
// What the reply does not say is what a model takes in (images, PDFs, audio):
// a per-model price of null there means "not priced apart", not "cannot". That
// is a vendor's own ability, so it is kept per channel below — one line per
// channel the station serves, never per model. A channel this script does not
// know is reported, and its models get no input abilities rather than a guess.
//
// Usage:
//   node scripts/sync-catalog.mjs --auth "eyJ..."             fetch and write
//     (the token alone is enough; "Bearer " is added when missing)
//   node scripts/sync-catalog.mjs --file channels.json        from a saved reply
//   cat channels.json | node scripts/sync-catalog.mjs --stdin from a pipe
//   node scripts/sync-catalog.mjs --file channels.json --check  verify only
//
// --url overrides the endpoint (default: the station's channels page).

import { readFile, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const OUT_DEFAULT = join(ROOT, "models.catalog.mjs")
const DEFAULT_URL = "https://api.beichenapi.com/api/v1/channels/available"

// CHANNEL_INPUT is what each channel's models take in, by the channel's own
// name in the reply. A vendor's abilities are the vendor's, not the model's
// name's: Claude reads images and PDFs, Gemini those and audio, xAI images
// alone, and the domestic channels serve text only.
const CHANNEL_INPUT = {
  CC: ["image", "pdf"],
  Gemini: ["image", "pdf", "audio"],
  Grok: ["image"],
  OpenAI: ["image"],
  "生图": ["image"],
  "GM1-DS/Minimax": [],
  "GM2-Kimi/GLM": [],
}

function argOf(argv, name) {
  const at = argv.indexOf(`--${name}`)
  return at >= 0 ? argv[at + 1] : undefined
}

async function readReply(argv) {
  const file = argOf(argv, "file")
  if (file) return readFile(file, "utf8")
  if (argv.includes("--stdin")) {
    const chunks = []
    for await (const chunk of process.stdin) chunks.push(chunk)
    return Buffer.concat(chunks).toString("utf8")
  }
  const auth = argOf(argv, "auth")
  if (!auth) throw new Error("give --auth <token>, --file <path>, or --stdin")
  // The token alone is enough: a panel's Authorization header is "Bearer <jwt>",
  // and pasting just the jwt is what people copy out of DevTools.
  const header = /^bearer\s/i.test(auth.trim()) ? auth.trim() : `Bearer ${auth.trim()}`
  const url = argOf(argv, "url") ?? DEFAULT_URL
  const res = await fetch(url, { headers: { accept: "application/json", authorization: header } })
  if (!res.ok) throw new Error(`${url} answered HTTP ${res.status}`)
  return res.text()
}

// channelsOf accepts the reply whole ({code, message, data}) or its data array.
function channelsOf(parsed) {
  const data = Array.isArray(parsed) ? parsed : parsed?.data
  if (!Array.isArray(data)) throw new Error("not a channels reply: no data array")
  return data
}

// KIND_WORDS are what a channel or a group names itself: a channel called
// 生图, or a group called "[生图专用]GPTimage2.6", serves models that make
// images; one named for video serves video. The station writes these names
// itself, so they are its own statement about the channel's purpose — the
// billing mode answers per model where it says so, and this answers for a
// channel whose models are billed per token all the same.
const KIND_WORDS = [
  ["image", ["生图", "图像", "绘图", "画图", "image", "draw"]],
  ["video", ["视频", "影片", "video", "t2v", "i2v"]],
]

// hintOf is the kind a channel's own names point at, when they point at
// exactly one: a channel that says it does both leaves every model to its own
// billing mode rather than guessing which of the two it is.
function hintOf(text) {
  const found = KIND_WORDS.filter(([, words]) => words.some((w) => text.includes(w))).map(([kind]) => kind)
  return found.length === 1 ? found[0] : undefined
}

function buildCatalog(channels) {
  const out = new Map()
  const unknown = new Map()
  for (const channel of channels) {
    const name = typeof channel?.name === "string" ? channel.name : ""
    const inputs = CHANNEL_INPUT[name]
    if (!inputs) unknown.set(name, unknown.get(name) ?? [])
    for (const section of Array.isArray(channel?.platforms) ? channel.platforms : []) {
      const platform = typeof section?.platform === "string" ? section.platform : ""
      const groups = Array.isArray(section?.groups) ? section.groups : []
      const named = [name, channel?.description ?? "", ...groups.map((g) => `${g?.name ?? ""} ${g?.description ?? ""}`)].join(" ")
      const hint = hintOf(named)
      for (const model of Array.isArray(section?.supported_models) ? section.supported_models : []) {
        const id = typeof model?.name === "string" ? model.name.trim() : ""
        if (!id) continue
        if (!inputs) unknown.get(name)?.push(id)
        const mode = String(model?.pricing?.billing_mode ?? "token").toLowerCase()
        const kind = mode === "image" ? "image" : mode === "video" ? "video" : "text"
        const key = id.toLowerCase()
        const had = out.get(key)
        // A station serving one model on two channels: the first it lists says
        // what it makes; a disagreement is worth telling the maintainer about.
        if (had) {
          if (had.kind !== kind) console.error(`conflict: ${id} is ${had.kind} on ${had.channel} and ${kind} on ${name}`)
          continue
        }
        out.set(key, { id, channel: name, platform, kind, in: inputs ?? [], hint })
      }
    }
  }
  return { entries: out, unknown }
}

function render(entries, source) {
  // stable order: by channel, then by id, compared by code unit so the file
  // doesn't move with the machine's locale
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
  const lines = [...entries.values()].sort((a, b) => cmp(a.channel, b.channel) || cmp(a.id, b.id))
  const body = lines.map((e) => {
    const takes = e.in.length ? `in: [${e.in.map((k) => JSON.stringify(k)).join(", ")}]` : "in: []"
    // The key is the id lower-cased so a lookup never depends on case, and
    // "id" keeps the station's own spelling exactly as it wrote it: the
    // catalogue records what the station says, it never renames a model.
    const hint = e.hint && e.kind === "text" ? `, hint: ${JSON.stringify(e.hint)}` : ""
    return `  ${(JSON.stringify(e.id.toLowerCase()) + ":").padEnd(26)} { id: ${JSON.stringify(e.id)}, channel: ${JSON.stringify(e.channel)}, platform: ${JSON.stringify(e.platform)}, makes: ${JSON.stringify(e.kind)}, ${takes}${hint} },`
  })
  return `// Generated by scripts/sync-catalog.mjs — do not edit by hand.
// Source: ${source}
// "makes" is the station's own billing mode (image → makes images, video →
// makes videos, token → a chat model); "in" is the channel's vendor abilities.
// Regenerate after the station's channels change:
//   node scripts/sync-catalog.mjs --auth "Bearer …"
export const CATALOG = {
${body.join("\n")}
}
`
}

const argv = process.argv.slice(2)
const text = await readReply(argv)
let parsed
try {
  parsed = JSON.parse(text)
} catch {
  throw new Error("the reply is not JSON")
}
const { entries, unknown } = buildCatalog(channelsOf(parsed))
if (!entries.size) throw new Error("the reply lists no models")
if (unknown.size) {
  console.error("channels this script does not know (their models get no input abilities):")
  for (const [name, ids] of unknown) console.error(`  ${JSON.stringify(name)}: ${ids.length} models`)
  console.error("add each to CHANNEL_INPUT in scripts/sync-catalog.mjs and run again")
}
// The source line is stable on purpose: a check run compares the committed
// catalogue against a saved reply, and a path in the comment would make every
// run differ.
const source = argOf(argv, "url") ?? "a saved channels reply"
const next = render(entries, source)
const kinds = [...entries.values()].reduce((acc, e) => ({ ...acc, [e.kind]: (acc[e.kind] ?? 0) + 1 }), {})

const OUT = argOf(argv, "out") ?? OUT_DEFAULT
if (argv.includes("--check")) {
  let current = ""
  try { current = await readFile(OUT, "utf8") } catch {}
  if (current !== next) {
    console.error("models.catalog.mjs is out of date: run this script without --check")
    process.exitCode = 1
  } else {
    console.log("models.catalog.mjs matches the reply")
  }
} else {
  await writeFile(OUT, next)
  console.log(`wrote ${OUT}: ${entries.size} models (${Object.entries(kinds).map(([k, n]) => `${k} ${n}`).join(", ")})`)
}
