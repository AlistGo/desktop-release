import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const repo = 'AlistGo/desktop-release'
const stable = /^v3\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const publicKey = 'RWSEaMPMEBOchTd5WRdvdFMHo9QP4lBTlR77NSMwxExa4QEsGRBmv5R4'

export function manifests(tag, asset, verify, date = new Date().toISOString()) {
  if (!stable.test(tag)) throw new Error('Expected a stable v3.x.y tag')
  const version = tag.slice(1)
  const prefix = `alist-desktop_${version}_`
  for (const suffix of [
    'x64.dmg', 'aarch64.dmg', 'amd64.deb', 'arm64.deb', 'amd64.AppImage', 'aarch64.AppImage',
    'x64-setup.exe', 'arm64-setup.exe', 'x64_en-US.msi',
  ]) asset(prefix + suffix)

  const platforms = {}
  function add(name, ...keys) {
    const path = asset(name)
    const signature = readFileSync(asset(name + '.sig'), 'utf8').trim()
    if (!signature) throw new Error(`Empty signature for ${name}`)
    verify(path, signature)
    const url = `https://github.com/${repo}/releases/download/${tag}/${name}`
    for (const key of keys) platforms[key] = { signature, url }
  }
  add('alist-desktop_x64.app.tar.gz', 'darwin-x86_64', 'darwin-x86_64-app')
  add('alist-desktop_aarch64.app.tar.gz', 'darwin-aarch64', 'darwin-aarch64-app')
  add(prefix + 'x64_en-US.msi.zip', 'windows-x86_64', 'windows-x86_64-msi')
  add(prefix + 'x64-setup.nsis.zip', 'windows-x86_64-nsis')
  add(prefix + 'arm64-setup.nsis.zip', 'windows-aarch64', 'windows-aarch64-nsis')
  add(prefix + 'amd64.AppImage.tar.gz', 'linux-x86_64')
  add(prefix + 'aarch64.AppImage.tar.gz', 'linux-aarch64')

  const latest = { version, notes: `AList Desktop ${tag}`, pub_date: date, platforms }
  const proxy = structuredClone(latest)
  for (const p of Object.values(proxy.platforms)) p.url = 'https://ghfast.top/' + p.url
  return { 'latest.json': latest, 'ghfast.top.proxy.json': proxy }
}

function verify(path, signature) {
  writeFileSync('verify.minisig', Buffer.from(signature, 'base64'))
  execFileSync('minisign', ['-Vm', path, '-P', publicKey, '-x', 'verify.minisig', '-q'])
}

function gh(...args) {
  return execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
}

export function publish(tag, run = gh, check = verify) {
  // Take only the expected 3.x installer and updater files from the matrix.
  const files = readdirSync('artifacts', { recursive: true }).map(p => join('artifacts', p))
  const uploads = []
  function asset(name) {
    const matches = files.filter(p => basename(p) === name)
    if (matches.length !== 1 || !statSync(matches[0]).size) throw new Error(`Missing, empty or duplicate ${name}`)
    uploads.push(matches[0])
    return matches[0]
  }
  for (const [name, data] of Object.entries(manifests(tag, asset, check))) {
    writeFileSync(name, JSON.stringify(data, null, 2) + '\n')
    uploads.push(name)
  }

  const endpoint = `repos/${repo}/releases`
  const releases = JSON.parse(run('api', '--paginate', '--slurp', endpoint + '?per_page=100')).flat()
  if (releases.some(r => !r.draft && stable.test(r.tag_name) && r.tag_name.localeCompare(tag, 'en', { numeric: true }) >= 0)) {
    throw new Error('A stable 3.x release of this version or newer is already published')
  }
  const { SOURCE_COMMIT, ALIST_VERSION, RCLONE_VERSION } = process.env
  const notes = `Source: AlistGo/desktop@${SOURCE_COMMIT}\nCore: ${ALIST_VERSION}\nRclone: ${RCLONE_VERSION}`
  let draft = releases.find(r => r.tag_name === tag)
  if (!draft) {
    draft = JSON.parse(run('api', '--method', 'POST', endpoint, '-f', `tag_name=${tag}`,
      '-F', 'draft=true', '-f', 'make_latest=false', '-f', `name=AList Desktop ${tag}`, '-f', `body=${notes}`))
  }
  if (!draft.draft || draft.prerelease) throw new Error('Expected a 3.x release draft')
  run('release', 'upload', tag, '--repo', repo, '--clobber', ...uploads)
  const remote = JSON.parse(run('api', `${endpoint}/${draft.id}`))
  if (!remote.draft || remote.tag_name !== tag || remote.assets.length !== uploads.length) {
    throw new Error('Draft or asset count changed during upload')
  }
  for (const path of uploads) {
    const file = remote.assets.find(a => a.name === basename(path))
    const bytes = readFileSync(path)
    const digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex')
    if (file?.size !== bytes.length || file.digest !== digest) throw new Error(`Remote mismatch: ${path}`)
  }
  // This is the only public operation. An earlier failure leaves Latest untouched.
  run('release', 'edit', tag, '--repo', repo, '--draft=false', '--latest', '--notes', notes)
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  publish(process.env.GITHUB_REF_NAME)
}
