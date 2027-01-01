// Brings the newest Orca release into this branch as one commit, keeping our own changes.
// Only the release's files are taken, not its history or its CI workflows, so the repo's built-in token may push it.
// Exit codes: 0 done or nothing new (see `changed=` in GITHUB_OUTPUT), 2 our changes and theirs touch the same lines.
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const UPSTREAM = 'https://github.com/stablyai/orca.git'
const RECORD = 'private/upstream.json'
const WORKFLOWS = '.github/workflows'
const IDENTITY = ['-c', 'user.name=tailnet-sync', '-c', 'user.email=tailnet-sync@users.noreply.github.com']

function git(args, env = {}) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    env: { ...process.env, ...env },
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit']
  }).trim()
}

function output(name, value) {
  console.log(`${name}=${value}`)
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`)
}

function fetchTag(tag) {
  git(['fetch', '--quiet', '--depth=1', UPSTREAM, `+refs/tags/${tag}:refs/upstream/${tag}`])
  return git(['rev-parse', `refs/upstream/${tag}^{commit}`])
}

/** The release as a parentless commit that carries our workflows, so theirs never enter the merge. */
function snapshot(commit) {
  const index = join(git(['rev-parse', '--absolute-git-dir']), 'tailnet-sync-index')
  rmSync(index, { force: true })
  const env = { GIT_INDEX_FILE: index }
  git(['read-tree', commit], env)
  git(['rm', '-r', '-q', '--cached', '--ignore-unmatch', WORKFLOWS], env)
  git(['read-tree', `--prefix=${WORKFLOWS}/`, `HEAD:${WORKFLOWS}`], env)
  const tree = git(['write-tree'], env)
  rmSync(index, { force: true })
  return git([...IDENTITY, 'commit-tree', tree, '-m', commit])
}

async function newestRelease() {
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'tailnet-sync' }
  if (process.env.GH_TOKEN) headers.authorization = `Bearer ${process.env.GH_TOKEN}`
  const response = await fetch('https://api.github.com/repos/stablyai/orca/releases/latest', { headers })
  if (!response.ok) throw new Error(`GitHub answered ${response.status} for the newest release`)
  return (await response.json()).tag_name
}

if (git(['status', '--porcelain', '--untracked-files=no']) !== '') {
  throw new Error('Commit or undo local changes first.')
}
const current = JSON.parse(readFileSync(RECORD, 'utf8'))
const tag = process.argv[2] ?? (await newestRelease())
if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error(`Not a stable release tag: ${tag}`)
output('tag', tag)
if (tag === current.tag) {
  output('changed', 'false')
  process.exit(0)
}

const baseCommit = fetchTag(current.tag)
// A tag that moved after we took it would make the merge wrong, and may mean tampering.
if (baseCommit !== current.commit) throw new Error(`${current.tag} now points at ${baseCommit}, not ${current.commit}`)
const nextCommit = fetchTag(tag)

let merged
try {
  merged = git(['merge-tree', '--write-tree', '--name-only', '--no-messages', `--merge-base=${snapshot(baseCommit)}`, 'HEAD', snapshot(nextCommit)])
} catch (error) {
  if (error.status !== 1) throw error
  const conflicts = [...new Set(String(error.stdout).trim().split('\n').slice(1))]
  output('conflicts', conflicts.join(' '))
  console.error(`\n${tag} and our changes touch the same lines in:\n  ${conflicts.join('\n  ')}`)
  process.exit(2)
}

git(['read-tree', '-u', '--reset', merged.split('\n')[0]])
writeFileSync(RECORD, `${JSON.stringify({ tag, commit: nextCommit }, null, 2)}\n`)
git(['add', RECORD])
git([...IDENTITY, 'commit', '--quiet', '--no-verify', '-m', `Update to Orca ${tag}`])
output('changed', 'true')
