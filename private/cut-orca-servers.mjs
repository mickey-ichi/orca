// Points every Orca-run service at a name that can never resolve (RFC 6761 `.invalid`).
// Runs on the checkout just before a build and is never committed, so upstream updates cannot conflict with it.
//   node private/cut-orca-servers.mjs          rewrite, then check
//   node private/cut-orca-servers.mjs --check  only check (also used on built output: --check out)
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const SOURCE_ROOTS = ['src', 'mobile/src', 'mobile/app', 'mobile/web-entry', 'config/electron-builder.config.cjs']
const SKIP_DIR = new Set(['node_modules', '.git', 'fixtures', '__tests__', 'locales'])
const SKIP_FILE = /\.(test|spec|fixture)\.|test-fixture|-test-fakes/
const CODE = /\.(ts|tsx|js|mjs|cjs|html)$/

// Anything here is called by the app itself. Links a person clicks (docs, download) stay as they are.
const REWRITES = [
  [/\b(login|relay|push|share|connector|console|app)\.onorca\.dev\b/g, '$1.onorca.invalid'],
  [/\b(connector|app|share|oidc|downloads)\.orca\.dev\b(?!\.)/g, '$1.orca.invalid'],
  [/https:\/\/(?:www\.)?orca\.dev\/(v1\/|whats-new\/|plugins\/(?:kill-list|stats)\.json)/g, 'https://orca.invalid/$1'],
  [/\bus\.i\.posthog\.com\b/g, 'posthog.invalid'],
  // Release lookups would offer Orca's own build over this one.
  [/https:\/\/github\.com\/stablyai\/orca\/releases(?=[./'"`])/g, 'https://github.invalid/stablyai/orca/releases'],
  [/owner: 'stablyai'/g, "owner: 'private-build-has-no-feed'"]
]

// A host of theirs that is not on this list stops the build, so a new service cannot slip in with an update.
const THEIR_URL = /(?:https?|wss?):\/\/[a-z0-9.-]*(?:onorca\.dev|(?<![a-z])orca\.dev|stably\.ai|posthog\.com)(?:\/[a-z0-9._/-]*)?/gi
const LINK_ONLY = [
  /^https:\/\/(www\.)?(onorca|orca)\.dev\/?$/,
  /^https:\/\/(www\.)?(onorca|orca)\.dev\/(docs|download|changelog|privacy|terms|plugins)(\/[\w./#-]*)?$/,
  // Offered as an app the person may connect; it is PostHog's service, used only once they add it.
  /^https:\/\/mcp\.posthog\.com\//
]

function* files(path) {
  if (statSync(path).isFile()) {
    yield path
    return
  }
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const child = join(path, entry.name)
    if (entry.isDirectory()) {
      if (!SKIP_DIR.has(entry.name)) yield* files(child)
    } else if (CODE.test(entry.name) && !SKIP_FILE.test(entry.name)) {
      yield child
    }
  }
}

const args = process.argv.slice(2)
const checkOnly = args.includes('--check')
const given = args.filter((arg) => !arg.startsWith('--'))
const roots = given.length > 0 ? given : SOURCE_ROOTS
const counts = REWRITES.map(() => 0)
const unknown = new Map()

for (const root of roots) {
  for (const file of files(root)) {
    const before = readFileSync(file, 'utf8')
    let text = before
    if (!checkOnly) {
      REWRITES.forEach(([pattern, to], index) => {
        text = text.replace(pattern, (...match) => {
          counts[index] += 1
          return to.replace(/\$1/g, match[1])
        })
      })
      if (text !== before) writeFileSync(file, text)
    }
    for (const line of text.split('\n')) {
      // Comments explain; they do not connect.
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) continue
      for (const [url] of line.matchAll(THEIR_URL)) {
        if (!LINK_ONLY.some((allowed) => allowed.test(url))) {
          unknown.set(url, [...(unknown.get(url) ?? []), file])
        }
      }
    }
  }
}

if (!checkOnly) {
  REWRITES.forEach(([pattern], index) => console.log(`${String(counts[index]).padStart(4)}  ${pattern.source}`))
  const dead = REWRITES.filter((_, index) => counts[index] === 0)
  if (dead.length > 0) {
    console.error(`\nThese patterns matched nothing, so Orca moved something: ${dead.map(([p]) => p.source).join(' | ')}`)
    process.exitCode = 1
  }
}
if (unknown.size > 0) {
  console.error('\nOrca addresses that are neither cut nor known to be plain links:')
  for (const [url, where] of unknown) console.error(`  ${url}\n      ${[...new Set(where)].slice(0, 3).join('\n      ')}`)
  process.exitCode = 1
}
if (!process.exitCode) console.log('\nNo Orca service address is left.')
