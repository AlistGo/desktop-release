import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'
import { publish } from './v3-release.mjs'

const tag = 'v3.71.0'
function fixture(t, { releases = [], corrupt = false } = {}) {
  const cwd = process.cwd()
  const dir = mkdtempSync(join(tmpdir(), 'desktop-v3-'))
  t.after(() => {
    process.chdir(cwd)
    rmSync(dir, { recursive: true, force: true })
  })
  process.chdir(dir)
  mkdirSync('artifacts/bundle', { recursive: true })
  const add = name => writeFileSync(`artifacts/bundle/alist-desktop_${name}`, name)
  for (const suffix of ['x64.dmg', 'aarch64.dmg', 'amd64.deb', 'arm64.deb', 'amd64.AppImage',
    'aarch64.AppImage', 'x64-setup.exe', 'arm64-setup.exe', 'x64_en-US.msi']) add('3.71.0_' + suffix)
  for (const archive of ['x64.app.tar.gz', 'aarch64.app.tar.gz', '3.71.0_amd64.AppImage.tar.gz',
    '3.71.0_aarch64.AppImage.tar.gz', '3.71.0_x64_en-US.msi.zip', '3.71.0_x64-setup.nsis.zip', '3.71.0_arm64-setup.nsis.zip']) {
    add(archive)
    add(archive + '.sig')
  }

  const calls = []
  let assets
  function run(...args) {
    calls.push(args)
    if (args.includes('--paginate')) return JSON.stringify([releases])
    if (args.includes('POST')) {
      assert.ok(args.includes('draft=true') && args.includes('make_latest=false'))
      return JSON.stringify({ id: 42, draft: true })
    }
    if (args[1] === 'upload') {
      assets = args.slice(args.indexOf('--clobber') + 1).map(path => {
        const bytes = readFileSync(path)
        const digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex')
        return { name: basename(path), size: bytes.length, digest: corrupt && path === 'latest.json' ? '' : digest }
      })
      return
    }
    if (args[1].endsWith('/42')) return JSON.stringify({ draft: true, tag_name: tag, assets })
    assert.equal(args[1], 'edit')
    assert.equal(assets.length, 25)
    assert.ok(args.includes('--draft=false') && args.includes('--latest'))
  }
  return { calls, run }
}

test('both manifests cover all Tauri v1 keys and the draft becomes Latest last', t => {
  const { run, calls } = fixture(t, { releases: [{ tag_name: 'v4.0.1' }, { tag_name: 'v3.9.0' }] })
  const checked = []
  publish(tag, run, (path, signature) => checked.push([path, signature]))
  assert.equal(checked.length, 7)
  assert.equal(calls.at(-1)[1], 'edit')
  const latest = JSON.parse(readFileSync('latest.json'))
  const proxy = JSON.parse(readFileSync('ghfast.top.proxy.json'))
  assert.equal(latest.version, '3.71.0')
  assert.equal(Object.keys(latest.platforms).length, 11)
  for (const os of ['darwin', 'linux', 'windows']) {
    for (const arch of ['x86_64', 'aarch64']) assert.ok(latest.platforms[os + '-' + arch])
  }
  for (const [key, entry] of Object.entries(latest.platforms)) {
    assert.ok(entry.url.includes('/download/v3.71.0/'))
    assert.equal(proxy.platforms[key].url, 'https://ghfast.top/' + entry.url)
    assert.equal(proxy.platforms[key].signature, entry.signature)
  }
})

test('wrong channel, bad signature, missing Linux build or missing installer fails before any API call', t => {
  const { run, calls } = fixture(t)
  for (const bad of ['v4.0.1', 'v3.71.0-beta.1', 'main', 'v3.01.0']) assert.throws(() => publish(bad, run, () => {}), /stable/)
  assert.throws(() => publish(tag, run, () => { throw new Error('unsigned') }), /unsigned/)
  rmSync('artifacts/bundle/alist-desktop_3.71.0_aarch64.AppImage.tar.gz.sig')
  assert.throws(() => publish(tag, run, () => {}), /AppImage.tar.gz.sig/)
  rmSync('artifacts/bundle/alist-desktop_3.71.0_arm64.deb')
  assert.throws(() => publish(tag, run, () => {}), /arm64.deb/)
  assert.equal(calls.length, 0)
})

test('previously published tags and older versions never replace a release', t => {
  const { run, calls } = fixture(t, { releases: [{ tag_name: 'v3.100.0', draft: false }] })
  assert.throws(() => publish(tag, run, () => {}), /already published/)
  assert.equal(calls.length, 1)
})

test('retry uses the existing draft and a remote digest mismatch prevents publication', t => {
  const { run, calls } = fixture(t, { releases: [{ id: 42, tag_name: tag, draft: true }], corrupt: true })
  assert.throws(() => publish(tag, run, () => {}), /Remote mismatch/)
  assert.ok(!calls.some(a => a.includes('POST') || a.includes('edit')))
})
