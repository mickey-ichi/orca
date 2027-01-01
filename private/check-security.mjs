// Reads an Orca release before it may be merged or built. It only reads git objects: nothing from the release runs.
//   node private/check-security.mjs <old commit | none> <new commit> [report file]
// Exit 0: no hard stop (the report still needs a person). Exit 3: hard stop.
import { execFileSync, spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const [oldArg, next, reportFile] = process.argv.slice(2)
if (!next) throw new Error('usage: check-security.mjs <old commit | none> <new commit> [report file]')
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
const full = oldArg === 'none'
const old = full ? EMPTY_TREE : oldArg

// Parts that never reach the Mac app: Orca's own servers, website and CI. Our fork drops their workflows.
const NOT_SHIPPED = [':(exclude)cloud', ':(exclude)docs', ':(exclude).github', ':(exclude)tests', ':(exclude)private']
const LOCKFILES = ['pnpm-lock.yaml', 'mobile/pnpm-lock.yaml']
const CODE = /\.(ts|tsx|js|mjs|cjs|jsx|html|sh|swift|rs|py|ps1|patch|plist|ya?ml|json|toml)$/
const TEST = /(\.(test|spec|fixture|test-support|test-fixture)\.|-test-|__tests__|__fixtures__|\/fixtures\/|\/testing\/|\/locales\/|pnpm-lock\.yaml$|Cargo\.lock$)/

// The release's own .gitattributes could mark a file "do not diff" and so hide it from this check.
process.env.GIT_ATTR_SOURCE = EMPTY_TREE
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] })
const show = (commit, path) => {
  if (commit === EMPTY_TREE) return ''
  try {
    return git('show', `${commit}:${path}`)
  } catch {
    return ''
  }
}
const stops = []
const looks = []
const clean = []
const add = (list, title, rows = []) => list.push({ title, rows })

// --- Packages -------------------------------------------------------------------------------------------------------
function npmPackages(text) {
  const found = new Map()
  for (const [, name, version] of text.matchAll(/^ {2}'?((?:@[^/'\s]+\/)?[^@'\s/]+)@(\d[^'():\s]*)'?:$/gm)) {
    found.set(`${name}@${version}`, { ecosystem: 'npm', name, version })
  }
  return found
}
function cratePackages(text) {
  const found = new Map()
  for (const [, name, version] of text.matchAll(/^name = "([^"]+)"\nversion = "([^"]+)"\nsource = "registry\+/gm)) {
    found.set(`${name}@${version}`, { ecosystem: 'crates.io', name, version })
  }
  return found
}
const crateLocks = git('ls-tree', '-r', '--name-only', next, 'native').split('\n').filter((path) => path.endsWith('Cargo.lock'))
function packagesAt(commit) {
  return new Map([
    ...LOCKFILES.flatMap((path) => [...npmPackages(show(commit, path))]),
    ...crateLocks.flatMap((path) => [...cratePackages(show(commit, path))])
  ])
}
const before = packagesAt(old)
const after = packagesAt(next)
if (after.size < 500) throw new Error(`Only ${after.size} packages were read from the lockfiles, so their format has changed.`)
const added = [...after].filter(([key]) => !before.has(key)).map(([, item]) => item)

// A package that does not come from the public registries skips every check they make.
const offRegistry = (commit) => new Set([
  ...LOCKFILES.flatMap((path) => show(commit, path).match(/resolution: \{[^}]*(?:tarball|type: git|type: directory|repo:)[^}]*\}/g) ?? []),
  ...crateLocks.flatMap((path) => show(commit, path).match(/^source = "(?!registry\+https:\/\/github\.com\/rust-lang\/crates\.io-index")[^"]+"/gm) ?? [])
])
const offBefore = offRegistry(old)
const offNew = [...offRegistry(next)].filter((item) => !offBefore.has(item))
if (offNew.length > 0) add(full ? looks : stops, 'Thư viện không lấy từ kho chính thức', offNew)
else add(clean, 'Mọi thư viện mới đều lấy từ kho chính thức')

async function post(url, body) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, { ...(body && { method: 'POST', body: JSON.stringify(body) }), signal: AbortSignal.timeout(30_000) })
      if (!response.ok) throw new Error(`${response.status}`)
      return await response.json()
    } catch (error) {
      // No answer must never read as "no problem".
      if (attempt === 4) throw new Error(`The vulnerability database did not answer: ${error.message}`)
      await new Promise((resolve) => setTimeout(resolve, attempt * 2000))
    }
  }
}
const all = [...after.values()]
const hits = new Map()
for (let from = 0; from < all.length; from += 500) {
  const part = all.slice(from, from + 500)
  const { results } = await post('https://api.osv.dev/v1/querybatch', {
    queries: part.map(({ ecosystem, name, version }) => ({ package: { ecosystem, name }, version }))
  })
  if (results?.length !== part.length) throw new Error('The vulnerability database gave an incomplete answer.')
  results.forEach((result, index) => {
    for (const { id } of result.vulns ?? []) hits.set(id, [...(hits.get(id) ?? []), part[index]])
  })
}
const ids = [...hits.keys()]
const details = []
for (let from = 0; from < ids.length; from += 12) {
  details.push(...(await Promise.all(ids.slice(from, from + 12).map((id) => post(`https://api.osv.dev/v1/vulns/${id}`)))))
}
const isNew = ({ name, version }) => !before.has(`${name}@${version}`)
const rowOf = (vuln) => {
  const where = hits.get(vuln.id)
  return `${vuln.id} · ${where.map(({ name, version }) => `${name}@${version}`).join(', ')}${!full && where.some(isNew) ? ' (mới thêm)' : ''} · ${(vuln.summary ?? '').slice(0, 110)}`
}
const live = details.filter((vuln) => !vuln.withdrawn)
const malware = live.filter(({ id }) => id.startsWith('MAL-'))
// Known to be this bad and still newly added: that is either an attack or a mistake.
const reckless = full ? [] : live.filter((vuln) => vuln.database_specific?.severity === 'CRITICAL' && hits.get(vuln.id).some(isNew))
const severe = live.filter((vuln) => !vuln.id.startsWith('MAL-') && !reckless.includes(vuln) && /^(CRITICAL|HIGH)$/.test(vuln.database_specific?.severity ?? ''))
const unrated = live.filter((vuln) => !vuln.id.startsWith('MAL-') && !vuln.database_specific?.severity)
const mild = live.length - malware.length - reckless.length - severe.length - unrated.length
if (malware.length > 0) add(stops, 'Thư viện đã bị báo là mã độc', malware.map(rowOf))
else add(clean, `${after.size} thư viện, không cái nào bị báo là mã độc (OSV)`)
if (reckless.length > 0) add(stops, 'Thư viện mới thêm có lỗ hổng nghiêm trọng đã biết', reckless.map(rowOf))
if (severe.length > 0) add(looks, 'Thư viện có lỗ hổng nặng đã biết', severe.map(rowOf))
else add(clean, 'Không thư viện nào có lỗ hổng mức cao hoặc nghiêm trọng đã biết')
if (unrated.length > 0) add(looks, 'Lỗ hổng chưa được chấm mức độ', unrated.map(rowOf))
if (mild > 0) add(clean, `${mild} lỗ hổng mức thấp hoặc vừa, không liệt kê`)

// --- What may run while installing ----------------------------------------------------------------------------------
const INSTALL_FILES = ['pnpm-workspace.yaml', 'mobile/pnpm-workspace.yaml', 'config/pnpmfile.cjs', '.npmrc', 'mobile/.npmrc']
const hooks = (commit) => ['package.json', 'mobile/package.json'].map((path) => {
  const scripts = JSON.parse(show(commit, path) || '{}').scripts ?? {}
  return ['preinstall', 'install', 'postinstall', 'prepare'].map((name) => `${path} ${name}: ${scripts[name] ?? '-'}`)
}).flat()
if (!full) {
  const oldHooks = new Set(hooks(old))
  const changed = [
    ...INSTALL_FILES.filter((path) => show(old, path) !== show(next, path)),
    ...hooks(next).filter((row) => !oldHooks.has(row)),
    ...git('diff', '--name-only', old, next, '--', 'config/patches', 'mobile/patches').split('\n').filter(Boolean)
  ]
  if (changed.length > 0) add(looks, 'Đổi cách cài đặt hoặc bản vá thư viện', changed)
  else add(clean, 'Lệnh chạy lúc cài đặt không đổi')
}
for (const path of LOCKFILES.map((lock) => lock.replace('pnpm-lock', 'pnpm-workspace'))) {
  const age = Number(/^minimumReleaseAge: (\d+)/m.exec(show(next, path))?.[1] ?? 0)
  if (age < 4320) add(stops, `${path} bỏ quy định thư viện phải ra đủ 3 ngày`)
}

// --- Code -----------------------------------------------------------------------------------------------------------
const PATTERNS = [
  ['Chạy code dựng từ chuỗi', /\beval\(|new Function\(/],
  ['Chuỗi mã hoá dài', /["'`](?:[A-Za-z0-9+/]{600,}={0,2}|(?:\\x[0-9a-f]{2}){60,})["'`]/],
  ['Đọc khoá hoặc mật khẩu trên máy', /\.ssh\/(?!config|known_hosts)|\.aws\/credentials|\.gnupg\/|\.netrc|find-(?:generic|internet)-password|Login Data|dump-keychain/],
  ['Tải về rồi chạy ngay', /(?:curl|wget)[^|\n]*\|\s*(?:sudo\s+)?(?:ba|z)?sh\b|Invoke-Expression|\biex\s*\(/],
  ['Nới lỏng bảo vệ của app', /nodeIntegration:\s*true|webSecurity:\s*false|contextIsolation:\s*false|\bsandbox:\s*false|allowRunningInsecureContent:\s*true|rejectUnauthorized:\s*false|NODE_TLS_REJECT_UNAUTHORIZED/],
  ['Tự chạy cùng máy', /LaunchAgents|LaunchDaemons|launchctl|crontab|setLoginItemSettings/]
]
// Characters that make code read differently from what it does.
const HIDDEN = /[\u202a-\u202e\u2066-\u2069]/
const URL_HOST = /(?:https?|wss?):\/\/([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,})(?![a-z0-9.-]*[$\{])/gi
const RESERVED = /(^|\.)(example|test|invalid|localhost|local)(\.(com|org|net))?$/i

const found = PATTERNS.map(() => [])
const hidden = []
const hosts = new Map()
const binaries = []
let changedFiles = 0
let file = ''
let line = 0
const diff = spawn('git', ['diff', '--no-color', '--no-ext-diff', '--no-renames', '-U0', old, next, '--', '.', ...NOT_SHIPPED], { stdio: ['ignore', 'pipe', 'inherit'] })
const closed = new Promise((resolve, reject) => diff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`git diff ended with ${code}`)))))
for await (const text of createInterface({ input: diff.stdout, crlfDelay: Infinity })) {
  if (text.startsWith('diff --git ')) {
    changedFiles += 1
    file = ''
  } else if (text.startsWith('+++ ')) file = text.slice(6)
  else if (text.startsWith('@@ ')) line = Number(/\+(\d+)/.exec(text)[1]) - 1
  else if (text.startsWith('Binary files ') && !text.endsWith('/dev/null differ')) {
    const path = /and b\/(.*) differ$/.exec(text)?.[1] ?? text
    if (!/\.(png|jpe?g|gif|webp|ico|icns|woff2?|ttf|otf|mp3|wav|ogg|mp4|webm)$/.test(path)) binaries.push(path)
  } else if (text[0] === '+' && file) {
    line += 1
    if (!CODE.test(file) || TEST.test(file)) continue
    const at = `${file}:${line}`
    if (HIDDEN.test(text)) hidden.push(at)
    const code = text.slice(1)
    if (/^\s*(\/\/|\*|\/\*|#)/.test(code)) continue
    PATTERNS.forEach(([, pattern], index) => {
      if (pattern.test(code)) found[index].push(`${at} · ${code.trim().slice(0, 120)}`)
    })
    for (const [, host] of code.matchAll(URL_HOST)) {
      const name = host.toLowerCase()
      if (!RESERVED.test(name)) hosts.set(name, [...(hosts.get(name) ?? []), at])
    }
  }
}
await closed

if (hidden.length > 0) add(stops, 'Ký tự ẩn làm code đọc khác với lúc chạy', hidden)
else add(clean, 'Không có ký tự ẩn trong code')
if (binaries.length > 0) add(looks, 'File nhị phân mới hoặc đổi, không đọc được nội dung', binaries)
else add(clean, 'Không có file nhị phân lạ')
PATTERNS.forEach(([title], index) => {
  if (found[index].length > 0) add(looks, title, found[index])
  else add(clean, `${title}: không có`)
})
const oldHosts = new Set()
if (!full && hosts.size > 0) {
  // git grep exits 1 when nothing matches.
  let text = ''
  try {
    text = git('grep', '-hoiE', '(https?|wss?)://[a-z0-9.-]+\\.[a-z]{2,}', old, '--', '.', ...NOT_SHIPPED)
  } catch {}
  for (const url of text.split('\n')) oldHosts.add(url.replace(/^\w+:\/\//, '').toLowerCase())
}
const newHosts = [...hosts].filter(([host]) => !oldHosts.has(host)).sort(([a], [b]) => a.localeCompare(b))
if (newHosts.length > 0) add(looks, full ? 'Mọi địa chỉ mạng có trong code' : 'Địa chỉ mạng mới trong code', newHosts.map(([host, where]) => `${host} · ${where[0]}${where.length > 1 ? ` và ${where.length - 1} chỗ nữa` : ''}`))
else add(clean, 'Không có địa chỉ mạng mới')

// --- Report ---------------------------------------------------------------------------------------------------------
const LIMIT = full ? 400 : 40
const section = ({ title, rows }) => rows.length === 0
  ? `- ${title}`
  : `<details><summary><b>${title}</b> (${rows.length})</summary>\n\n\`\`\`text\n${rows.slice(0, LIMIT).join('\n').replaceAll('```', "'''")}${rows.length > LIMIT ? `\n… còn ${rows.length - LIMIT} dòng` : ''}\n\`\`\`\n\n</details>`
const report = [
  `**Kết quả: ${stops.length > 0 ? '⛔ DỪNG, không được build' : looks.length > 0 ? '🔎 Không thấy mã độc đã biết, có mục cần người xem' : '✅ Không có gì bất thường'}**`,
  '',
  `${full ? 'Kiểm toàn bộ' : `So với \`${old.slice(0, 12)}\``}, bản \`${next.slice(0, 12)}\`: ${changedFiles} file${full ? '' : ' đổi'}, ${added.length} thư viện${full ? '' : ' mới hoặc đổi phiên bản'}.`,
  '',
  ...(stops.length > 0 ? ['### Phải dừng', '', ...stops.map(section), ''] : []),
  ...(looks.length > 0 ? ['### Cần xem', '', ...looks.map(section), ''] : []),
  '### Đã kiểm, ổn',
  '',
  ...clean.map(section),
  '',
  'Máy chỉ bắt được dấu hiệu đã biết, và không soi mẫu lạ trong file test. Mã độc viết khéo vẫn có thể lọt qua.'
].join('\n')
if (reportFile) writeFileSync(reportFile, `${report}\n`)
console.log(report)
process.exit(stops.length > 0 ? 3 : 0)
