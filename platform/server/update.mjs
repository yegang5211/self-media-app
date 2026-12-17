// 检查 GitHub Release 最新版本，并代理下载安卓 APK；与手机版使用同一发布源。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const UPDATE_REPO = process.env.UPDATE_REPO || 'yegang5211/self-media-app'
const UPDATE_CHECK_TTL_MS = Number(process.env.UPDATE_CHECK_TTL_MS || 5 * 60 * 1000)
const UPDATE_APK_TTL_MS = Number(process.env.UPDATE_APK_TTL_MS || 10 * 60 * 1000)
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || ''
const RELEASES_DIR = process.env.UPDATE_RELEASES_DIR
  || path.resolve(__dirname, '..', '..', 'self-media-mobile', 'releases')

let updateCache = { at: 0, release: null }
let apkCache = { key: '', at: 0, buf: null, name: '' }

async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    return await fetch(url, { ...options, signal: ctrl.signal })
  } finally {
    clearTimeout(timer)
  }
}

function githubHeaders(accept) {
  const headers = { 'User-Agent': 'self-media-platform-update-check', Accept: accept }
  if (GITHUB_TOKEN) headers.Authorization = `Bearer ${GITHUB_TOKEN}`
  return headers
}

async function loadLatestRelease(force = false) {
  const now = Date.now()
  if (!force && updateCache.at && now - updateCache.at < UPDATE_CHECK_TTL_MS) {
    return { ok: true, release: updateCache.release }
  }
  try {
    const r = await fetchWithTimeout(
      `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`,
      { headers: githubHeaders('application/vnd.github+json') },
      8000,
    )
    if (r.status === 404) {
      updateCache = { at: now, release: null }
      return { ok: true, release: null }
    }
    if (!r.ok) throw new Error(`GitHub HTTP ${r.status}`)
    const release = await r.json()
    updateCache = { at: now, release }
    return { ok: true, release }
  } catch (e) {
    if (updateCache.release) return { ok: true, release: updateCache.release, stale: true }
    const msg = e && e.name === 'AbortError' ? '请求 GitHub 超时' : String((e && e.message) || e)
    return { ok: false, error: msg }
  }
}

function normalizeRelease(rel) {
  if (!rel) return null
  const assets = Array.isArray(rel.assets) ? rel.assets : []
  const apk = assets.find((a) => typeof a.name === 'string' && a.name.toLowerCase().endsWith('.apk'))
  return {
    version: String(rel.tag_name || rel.name || '').replace(/^v/i, ''),
    tag: rel.tag_name || '',
    name: rel.name || '',
    notes: rel.body || '',
    published_at: rel.published_at || '',
    html_url: rel.html_url || `https://github.com/${UPDATE_REPO}/releases/latest`,
    apk: apk
      ? {
          name: apk.name,
          size: Number(apk.size || 0),
          url: '/api/update/apk',
          download_url: apk.browser_download_url || '',
        }
      : null,
  }
}

export async function handleUpdate(req, res, u) {
  const force = u.searchParams.get('refresh') === '1'
  const result = await loadLatestRelease(force)
  const body = {
    ok: result.ok,
    repo: UPDATE_REPO,
    latest: result.ok ? normalizeRelease(result.release) : null,
    ...(result.ok ? {} : { error: result.error || '检查更新失败' }),
    checked_at: new Date().toISOString(),
  }
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(req.method === 'HEAD' ? undefined : JSON.stringify(body))
}

export async function handleUpdateApk(req, res) {
  const result = await loadLatestRelease(false)
  if (!result.ok) {
    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ ok: false, error: result.error }))
    return
  }
  const release = result.release
  const assets = release && Array.isArray(release.assets) ? release.assets : []
  const apk = assets.find((a) => typeof a.name === 'string' && a.name.toLowerCase().endsWith('.apk'))
  if (!apk || !apk.browser_download_url) {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ ok: false, error: '最新版本没有 APK 安装包' }))
    return
  }
  const key = `${release.id || release.tag_name || ''}:${apk.id || apk.name}`
  let localBuf = null
  let localName = apk.name
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(RELEASES_DIR, 'latest.json'), 'utf-8'))
    const metaTag = String(meta.tag || meta.version || '').replace(/^v/i, '')
    const releaseTag = String(release.tag_name || '').replace(/^v/i, '')
    if (metaTag && releaseTag && metaTag === releaseTag) {
      const file = path.join(RELEASES_DIR, path.basename(String(meta.file || 'latest.apk')))
      const st = fs.statSync(file)
      if (st.isFile() && st.size > 1024) {
        localBuf = fs.readFileSync(file)
        localName = String(meta.name || path.basename(file))
      }
    }
  } catch {
    localBuf = null
  }

  if (localBuf) {
    apkCache = { key, at: Date.now(), buf: localBuf, name: localName }
  } else if (apkCache.key !== key || !apkCache.buf || Date.now() - apkCache.at > UPDATE_APK_TTL_MS) {
    try {
      const r = await fetchWithTimeout(
        apk.browser_download_url,
        { headers: githubHeaders('application/octet-stream'), redirect: 'follow' },
        60000,
      )
      if (!r.ok) throw new Error(`GitHub 下载失败（HTTP ${r.status}）`)
      const buf = Buffer.from(await r.arrayBuffer())
      apkCache = { key, at: Date.now(), buf, name: apk.name }
    } catch (e) {
      const msg = e && e.name === 'AbortError' ? '下载 APK 超时' : String((e && e.message) || e)
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ ok: false, error: msg }))
      return
    }
  }
  const cd = `attachment; filename="update.apk"; filename*=UTF-8''${encodeURIComponent(apkCache.name || apk.name || 'update.apk')}`
  res.writeHead(200, {
    'Content-Type': 'application/vnd.android.package-archive',
    'Content-Length': apkCache.buf.length,
    'Content-Disposition': cd,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(req.method === 'HEAD' ? undefined : apkCache.buf)
}
