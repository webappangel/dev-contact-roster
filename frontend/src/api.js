// Real API client, plus an in-browser mock used for the static demo build (VITE_DEMO=1).
export const DEMO = import.meta.env.VITE_DEMO === '1'
export const PLATFORMS = ['upwork', 'freelancer', 'fiverr', 'guru', 'peopleperhour', 'contra', 'workana', 'truelancer', 'other']
export const PLATFORM_LABEL = {
  upwork: 'Upwork', freelancer: 'Freelancer', fiverr: 'Fiverr', guru: 'Guru', peopleperhour: 'PeoplePerHour',
  contra: 'Contra', workana: 'Workana', truelancer: 'Truelancer', other: 'Other',
}

const KEY_STORE = 'roster.adminKey'
export const getKey = () => localStorage.getItem(KEY_STORE) || ''
export const setKey = (k) => localStorage.setItem(KEY_STORE, k)

async function http(path, { method = 'GET', body, admin = true, raw = false } = {}) {
  const headers = {}
  if (admin) headers['X-Admin-Key'] = getKey()
  if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json'
  const res = await fetch(path, {
    method, headers, body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) {
    let msg = res.statusText
    try { msg = (await res.json()).detail || msg } catch { /* not json */ }
    const err = new Error(typeof msg === 'string' ? msg : 'Request failed')
    err.status = res.status
    throw err
  }
  return raw ? res.blob() : res.json()
}

function saveBlob(blob, name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

const realApi = {
  stats: () => http('/api/stats'),
  history: () => http('/api/history'),
  contacts: (p) => http('/api/contacts?' + new URLSearchParams(Object.entries(p).filter(([, v]) => v))),
  remove: (id) => http(`/api/contacts/${id}`, { method: 'DELETE' }),
  runNow: () => http('/api/runs', { method: 'POST' }),
  importCsv: (file) => { const f = new FormData(); f.append('file', file); return http('/api/import', { method: 'POST', body: f }) },
  signup: (body) => http('/api/signup', { method: 'POST', body, admin: false }),
  optout: (body) => http('/api/optout', { method: 'POST', body, admin: false }),
  exportFile: async (kind) => saveBlob(await http(`/api/export.${kind}`, { raw: true }), `contacts.${kind}`),
}

// ---------------- demo mock (mirrors backend rules) ----------------

const DB_KEY = 'roster.demo.v1'
const GMAIL = /^[a-z0-9](?:[a-z0-9.+]*[a-z0-9])?@(gmail\.com|googlemail\.com)$/
const USER = /^[A-Za-z0-9_.-]{2,60}$/
const DOMAINS = Object.fromEntries(PLATFORMS.filter((p) => p !== 'other').map((p) => [p, `${p}.com`]))

function fail(msg, status = 422) { const e = new Error(msg); e.status = status; throw e }
const gkey = (g) => g.split('@')[0].split('+')[0].replaceAll('.', '') + '@gmail.com'

function clean(raw, { seed = false } = {}) {
  const platform = String(raw.platform || '').trim().toLowerCase().replace('.com', '').replace(/\s/g, '')
  if (!PLATFORMS.includes(platform)) fail(`unknown platform '${raw.platform}'`)
  let username = (raw.username || '').trim().replace(/^@/, '') || null
  if (username && !USER.test(username)) fail(`bad username '${raw.username}'`)
  let gmail = (raw.gmail || '').trim().toLowerCase() || null
  if (gmail && !seed) {
    if (!GMAIL.test(gmail)) fail(`not a Gmail address '${raw.gmail}'`)
    if (gmail.split('@')[0].split('+')[0].replaceAll('.', '').length < 6) fail(`not a valid Gmail address '${raw.gmail}'`)
  }
  if (!username && !gmail) fail('needs a username or a Gmail address')
  let profile_url = (raw.profile_url || '').trim() || null
  if (profile_url) {
    let host
    try { const u = new URL(profile_url); if (!/^https?:$/.test(u.protocol)) throw 0; host = u.hostname } catch { fail(`bad profile URL '${raw.profile_url}'`) }
    const d = DOMAINS[platform]
    if (d && host !== d && !host.endsWith('.' + d)) fail(`profile URL is not on ${platform}`)
  }
  return { username, gmail, platform, profile_url, ukey: username?.toLowerCase() || null, gkey: gmail ? gkey(gmail) : null }
}

function seedDb() {
  // Fake sample rows. The hyphenated addresses cannot exist at Gmail, so they belong to nobody.
  const names = ['react-ana', 'py-builder', 'node-kev', 'flutter-mia', 'go-tomas', 'vue-lina', 'rails-omar', 'php-sara',
    'swift-jon', 'kotlin-eva', 'dotnet-raj', 'data-li', 'devops-nik', 'ml-priya', 'unity-sam', 'wp-elena', 'qa-marco',
    'rust-ivy', 'shopify-ben', 'laravel-zoe', 'angular-ali', 'django-meg', 'next-aron', 'ios-hana', 'nest-dan']
  const plats = ['upwork', 'freelancer', 'fiverr', 'upwork', 'guru', 'contra', 'workana', 'peopleperhour', 'truelancer',
    'upwork', 'freelancer', 'fiverr', 'contra', 'upwork', 'guru', 'workana', 'freelancer', 'contra', 'fiverr',
    'peopleperhour', 'upwork', 'freelancer', 'truelancer', 'fiverr', 'workana']
  const now = Date.now()
  const contacts = names.map((n, i) => {
    const hasGmail = i % 3 !== 2
    const c = clean({ username: n.replaceAll('-', '_'), gmail: hasGmail ? `demo-${n}@gmail.com` : '', platform: plats[i] }, { seed: true })
    return { ...c, id: i + 1, source: i % 4 === 0 ? 'import' : 'signup', consent: true, discovery_date: new Date(now - (names.length - i) * 5.3e6).toISOString() }
  })
  const h = (k, ago, a, d, r, rm, note) => ({ kind: k, started_at: new Date(now - ago).toISOString(), finished_at: new Date(now - ago + 900).toISOString(), added: a, duplicates: d, rejected: r, removed: rm, note })
  const runs = [
    h('import', 9.0e7, 7, 2, 1, 0, 'upload march_signups.csv | row 9: not a Gmail address'),
    h('scheduled', 8.6e7, 0, 0, 0, 0, 'no new files'),
    h('signup', 6.1e7, 1, 0, 0, 0, null),
    h('scheduled', 5.0e7, 6, 1, 0, 1, '1 file(s): partner_feed.csv'),
    h('signup', 3.2e7, 1, 0, 0, 0, null),
    h('optout', 2.1e7, 0, 0, 0, 1, null),
    h('signup', 9.0e6, 0, 1, 0, 0, null),
    h('scheduled', 3.6e6, 0, 0, 0, 0, 'no new files'),
  ].map((r, i) => ({ ...r, id: i + 1 }))
  return { contacts, runs, nextId: contacts.length + 1, nextRun: runs.length + 1 }
}

const load = () => { try { return JSON.parse(localStorage.getItem(DB_KEY)) || seedDb() } catch { return seedDb() } }
const save = (db) => localStorage.setItem(DB_KEY, JSON.stringify(db))
const wait = (v) => new Promise((r) => setTimeout(() => r(v), 180))
const strip = ({ ukey, gkey: _g, ...c }) => c

function addOne(db, raw, source, consent) {
  const c = clean(raw)
  const dup = db.contacts.some((x) => (c.gkey && x.gkey === c.gkey) || (c.ukey && x.ukey === c.ukey && x.platform === c.platform))
  if (dup) return 'duplicate'
  db.contacts.push({ ...c, id: db.nextId++, source, consent, discovery_date: new Date().toISOString() })
  return 'added'
}
function logRun(db, r) {
  const t = new Date().toISOString()
  const run = { id: db.nextRun++, started_at: t, finished_at: t, added: 0, duplicates: 0, rejected: 0, removed: 0, note: null, ...r }
  db.runs.push(run)
  return run
}

function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (ch === '"') q = false; else cell += ch }
    else if (ch === '"') q = true
    else if (ch === ',') { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = '' }
    else cell += ch
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows.filter((r) => r.some((c) => c.trim()))
}

const HEADERS = ['ID', 'Username', 'Gmail', 'Platform', 'Public Profile URL', 'Discovery Date']
const exportRows = (db) => db.contacts.map((c) => [c.id, c.username || '', c.gmail || '', c.platform, c.profile_url || '', c.discovery_date.slice(0, 16).replace('T', ' ')])

const mockApi = {
  async stats() {
    const db = load()
    const count = (f) => db.contacts.filter(f).length
    return wait({
      usernames: count((c) => c.username), gmails: count((c) => c.gmail), total: db.contacts.length,
      by_platform: PLATFORMS.map((p) => ({ platform: p, total: count((c) => c.platform === p), gmails: count((c) => c.platform === p && c.gmail) })),
      next_scheduled_run: new Date(Math.ceil(Date.now() / 3.6e6) * 3.6e6).toISOString(),
    })
  },
  history: async () => wait([...load().runs].reverse()),
  async contacts({ platform, q, page = 1, size = 25 }) {
    let items = [...load().contacts].reverse()
    if (platform) items = items.filter((c) => c.platform === platform)
    if (q) items = items.filter((c) => (c.ukey || '').includes(q.toLowerCase()) || (c.gmail || '').includes(q.toLowerCase()))
    return wait({ total: items.length, page, size, items: items.slice((page - 1) * size, page * size).map(strip) })
  },
  async remove(id) { const db = load(); db.contacts = db.contacts.filter((c) => c.id !== id); save(db); return wait({ deleted: id }) },
  async runNow() { const db = load(); const r = logRun(db, { kind: 'scheduled', note: 'no new files (demo has no import folder)' }); save(db); return wait(r) },
  async importCsv(file) {
    const rows = parseCsv((await file.text()).replace(/^﻿/, ''))
    const head = (rows.shift() || []).map((h) => h.trim().toLowerCase())
    if (!head.includes('platform') || !(head.includes('username') || head.includes('gmail'))) fail("CSV needs a 'platform' column and a 'username' or 'gmail' column")
    const db = load(); const run = { kind: 'import', added: 0, duplicates: 0, rejected: 0 }; const errs = []
    rows.forEach((r, i) => {
      const o = Object.fromEntries(head.map((h, j) => [h, (r[j] || '').trim()]))
      try { addOne(db, o, 'import', ['1', 'yes', 'true', 'y'].includes((o.consent || '').toLowerCase())) === 'added' ? run.added++ : run.duplicates++ }
      catch (e) { run.rejected++; if (errs.length < 5) errs.push(`row ${i + 2}: ${e.message}`) }
    })
    const out = logRun(db, { ...run, note: [`upload ${file.name}`, ...(errs.length ? [errs.join('; ')] : [])].join(' | ') })
    save(db); return wait(out)
  },
  async signup(body) {
    if (!body.consent) fail('consent is required to be listed', 400)
    const db = load(); const status = addOne(db, body, 'signup', true)
    logRun(db, { kind: 'signup', added: +(status === 'added'), duplicates: +(status === 'duplicate') }); save(db)
    return wait({ status })
  },
  async optout({ gmail, username, platform }) {
    const db = load(); let match = []
    if (gmail) { const g = gmail.trim().toLowerCase(); if (!GMAIL.test(g)) fail(`not a Gmail address '${gmail}'`); match = db.contacts.filter((c) => c.gkey === gkey(g)) }
    else if (username && platform) match = db.contacts.filter((c) => c.ukey === username.trim().replace(/^@/, '').toLowerCase() && c.platform === platform)
    else fail('give your Gmail, or your username and platform')
    db.contacts = db.contacts.filter((c) => !match.includes(c))
    logRun(db, { kind: 'optout', removed: match.length }); save(db)
    return wait({ removed: match.length })
  },
  async exportFile(kind) {
    const db = load(); const rows = exportRows(db)
    if (kind === 'csv') {
      const esc = (v) => /[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : v
      saveBlob(new Blob(['﻿' + [HEADERS, ...rows].map((r) => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv' }), 'contacts.csv')
    } else {
      const { default: writeXlsxFile } = await import('write-excel-file/browser')
      const data = [HEADERS.map((h) => ({ value: h, fontWeight: 'bold' })), ...rows.map((r) => r.map((v) => ({ value: v })))]
      const blob = await writeXlsxFile(data, { columns: [8, 24, 32, 16, 48, 18].map((width) => ({ width })), stickyRowsCount: 1 }).toBlob()
      saveBlob(blob, 'contacts.xlsx')
    }
  },
  resetDemo() { localStorage.removeItem(DB_KEY) },
}

export const api = DEMO ? mockApi : realApi
