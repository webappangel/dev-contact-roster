import { useCallback, useEffect, useState } from 'react'
import { api, DEMO, PLATFORMS, PLATFORM_LABEL, getKey, setKey } from './api'

const ADMIN_TABS = [['dashboard', 'Dashboard'], ['contacts', 'Contacts'], ['import', 'Import']]
const PUBLIC_TABS = [['join', 'Join form'], ['optout', 'Opt out']]

function useHash() {
  const read = () => location.hash.replace('#/', '') || 'dashboard'
  const [tab, setTab] = useState(read)
  useEffect(() => { const f = () => setTab(read()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  return tab
}

const fmt = (iso) => iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-'
const mask = (g) => { if (!g) return ''; const [l, d] = g.split('@'); return `${l.slice(0, 2)}${'*'.repeat(Math.min(6, Math.max(3, l.length - 3)))}${l.slice(-1)}@${d}` }

export default function App() {
  const tab = useHash()
  const [authed, setAuthed] = useState(DEMO || !!getKey())
  const isPublic = PUBLIC_TABS.some(([k]) => k === tab)

  return (
    <div className="shell">
      <header className="top">
        <div className="brand"><span className="dot" aria-hidden />Dev Contact Roster</div>
        <nav>
          {ADMIN_TABS.map(([k, l]) => <a key={k} href={`#/${k}`} className={tab === k ? 'on' : ''}>{l}</a>)}
          <span className="sep" />
          {PUBLIC_TABS.map(([k, l]) => <a key={k} href={`#/${k}`} className={tab === k ? 'on' : ''}>{l}</a>)}
        </nav>
        {!DEMO && authed && <button className="ghost small" onClick={() => { setKey(''); setAuthed(false) }}>Sign out</button>}
      </header>
      {DEMO && <div className="demo-bar">Demo mode: sample data lives in your browser only. <button className="link" onClick={() => { api.resetDemo(); location.reload() }}>Reset demo data</button></div>}
      <main>
        {isPublic ? (tab === 'join' ? <Join /> : <OptOut />)
          : !authed ? <KeyGate onOk={() => setAuthed(true)} />
          : tab === 'contacts' ? <Contacts onAuthFail={() => setAuthed(false)} />
          : tab === 'import' ? <ImportView onAuthFail={() => setAuthed(false)} />
          : <Dashboard onAuthFail={() => setAuthed(false)} />}
      </main>
      <footer>Only people who signed up themselves, or contacts you already own, are stored. Nothing is scraped from freelance platforms.</footer>
    </div>
  )
}

function KeyGate({ onOk }) {
  const [k, setK] = useState('')
  const [err, setErr] = useState('')
  const submit = async (e) => {
    e.preventDefault(); setKey(k)
    try { await api.stats(); onOk() } catch (x) { setErr(x.status === 401 ? 'Wrong admin key.' : x.message); setKey('') }
  }
  return (
    <form className="card narrow" onSubmit={submit}>
      <h2>Admin sign-in</h2>
      <p className="muted">Enter the ADMIN_KEY set on the server.</p>
      <input type="password" value={k} onChange={(e) => setK(e.target.value)} placeholder="Admin key" autoFocus />
      {err && <p className="err">{err}</p>}
      <button disabled={!k}>Continue</button>
    </form>
  )
}

function useLoad(fn, deps, onAuthFail) {
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const reload = useCallback(() => {
    fn().then((d) => { setData(d); setErr('') }).catch((e) => { if (e.status === 401) onAuthFail?.(); else setErr(e.message) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(() => { reload() }, [reload])
  return [data, err, reload]
}

function Dashboard({ onAuthFail }) {
  const [stats, err1, reloadStats] = useLoad(api.stats, [], onAuthFail)
  const [history, err2, reloadHist] = useLoad(api.history, [], onAuthFail)
  const [busy, setBusy] = useState('')
  const act = async (name, fn) => { setBusy(name); try { await fn() } catch (e) { alertBox(e.message) } finally { setBusy('') } }
  const runNow = () => act('run', async () => { await api.runNow(); reloadStats(); reloadHist() })

  if (err1 || err2) return <p className="err">{err1 || err2}</p>
  if (!stats || !history) return <p className="muted">Loading...</p>
  const max = Math.max(1, ...stats.by_platform.map((p) => p.total))
  const rows = [...stats.by_platform].filter((p) => p.total > 0 || p.platform !== 'other').sort((a, b) => b.total - a.total)

  return (
    <>
      <section className="tiles">
        <Tile label="Usernames collected" value={stats.usernames} />
        <Tile label="Gmail addresses listed" value={stats.gmails} sub={`${stats.total ? Math.round((stats.gmails / stats.total) * 100) : 0}% of records`} />
        <Tile label="Total records" value={stats.total} />
        <Tile label="Next scheduled run" value={fmt(stats.next_scheduled_run)} small />
      </section>

      <section className="grid2">
        <div className="card">
          <div className="card-head">
            <h2>Records by platform</h2>
          </div>
          <ul className="bars" role="list">
            {rows.map((p) => (
              <li key={p.platform} className="bar-row" tabIndex={0}>
                <span className="bar-label">{PLATFORM_LABEL[p.platform]}</span>
                <span className="bar-track">
                  <span className="bar" style={{ width: `${(p.total / max) * 100}%` }} />
                  <span className="tip" role="tooltip">{PLATFORM_LABEL[p.platform]}: {p.total} records, {p.gmails} with Gmail</span>
                </span>
                <span className="bar-val">{p.total}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="card">
          <div className="card-head"><h2>Export</h2></div>
          <p className="muted">All records with ID, username, Gmail, platform, profile URL and discovery date.</p>
          <div className="row">
            <button onClick={() => act('csv', () => api.exportFile('csv'))} disabled={!!busy}>{busy === 'csv' ? 'Preparing...' : 'Download CSV'}</button>
            <button onClick={() => act('xlsx', () => api.exportFile('xlsx'))} disabled={!!busy}>{busy === 'xlsx' ? 'Preparing...' : 'Download Excel'}</button>
          </div>
          <hr />
          <h3>Scheduled run</h3>
          <p className="muted">Imports CSV files dropped into the server's import folder, then removes any duplicates.</p>
          <button className="ghost" onClick={runNow} disabled={!!busy}>{busy === 'run' ? 'Running...' : 'Run now'}</button>
        </div>
      </section>

      <section className="card">
        <div className="card-head"><h2>Search and import history</h2></div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>When</th><th>Type</th><th className="num">Added</th><th className="num">Duplicates</th><th className="num">Rejected</th><th className="num">Removed</th><th>Note</th></tr></thead>
            <tbody>
              {history.length === 0 && <tr><td colSpan={7} className="muted">No runs yet.</td></tr>}
              {history.map((h) => (
                <tr key={h.id}>
                  <td className="nowrap">{fmt(h.started_at)}</td>
                  <td><span className={`chip ${h.kind}`}>{h.kind}</span></td>
                  <td className="num">{h.added}</td><td className="num">{h.duplicates}</td><td className="num">{h.rejected}</td><td className="num">{h.removed}</td>
                  <td className="note">{h.note || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}

function Tile({ label, value, sub, small }) {
  return (
    <div className="tile">
      <div className="tile-label">{label}</div>
      <div className={small ? 'tile-value small' : 'tile-value'}>{value}</div>
      {sub && <div className="tile-sub">{sub}</div>}
    </div>
  )
}

function Contacts({ onAuthFail }) {
  const [platform, setPlatform] = useState('')
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [reveal, setReveal] = useState(false)
  const [data, err, reload] = useLoad(() => api.contacts({ platform, q: query, page, size: 20 }), [platform, query, page], onAuthFail)
  useEffect(() => { const t = setTimeout(() => { setQuery(q); setPage(1) }, 250); return () => clearTimeout(t) }, [q])

  const del = async (c) => { if (await confirmBox(`Remove ${c.username || c.gmail}?`)) { await api.remove(c.id); reload() } }
  const pages = data ? Math.max(1, Math.ceil(data.total / data.size)) : 1

  return (
    <section className="card">
      <div className="card-head wrap">
        <h2>Contacts {data && <span className="muted">({data.total})</span>}</h2>
        <div className="row">
          <input placeholder="Search username or Gmail" value={q} onChange={(e) => setQ(e.target.value)} />
          <select value={platform} onChange={(e) => { setPlatform(e.target.value); setPage(1) }}>
            <option value="">All platforms</option>
            {PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}
          </select>
          <label className="check"><input type="checkbox" checked={reveal} onChange={(e) => setReveal(e.target.checked)} /> Show full Gmail</label>
        </div>
      </div>
      {err && <p className="err">{err}</p>}
      <div className="table-wrap">
        <table>
          <thead><tr><th className="num">ID</th><th>Username</th><th>Gmail</th><th>Platform</th><th>Profile</th><th>Source</th><th>Discovered</th><th /></tr></thead>
          <tbody>
            {data?.items.length === 0 && <tr><td colSpan={8} className="muted">No contacts match.</td></tr>}
            {data?.items.map((c) => (
              <tr key={c.id}>
                <td className="num">{c.id}</td>
                <td>{c.username || <span className="muted">-</span>}</td>
                <td className="mono">{c.gmail ? (reveal ? c.gmail : mask(c.gmail)) : <span className="muted">-</span>}</td>
                <td>{PLATFORM_LABEL[c.platform]}</td>
                <td>{c.profile_url ? <a href={c.profile_url} target="_blank" rel="noreferrer noopener">open</a> : <span className="muted">-</span>}</td>
                <td><span className={`chip ${c.source}`}>{c.source}</span></td>
                <td className="nowrap">{fmt(c.discovery_date)}</td>
                <td><button className="ghost small" onClick={() => del(c)}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="pager">
        <button className="ghost small" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span className="muted">Page {page} of {pages}</span>
        <button className="ghost small" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
      </div>
    </section>
  )
}

function ImportView({ onAuthFail }) {
  const [file, setFile] = useState(null)
  const [res, setRes] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const go = async (e) => {
    e.preventDefault(); setBusy(true); setErr(''); setRes(null)
    try { setRes(await api.importCsv(file)) } catch (x) { if (x.status === 401) onAuthFail(); else setErr(x.message) } finally { setBusy(false) }
  }
  const sample = 'username,gmail,platform,profile_url,consent\njane_dev,jane.developer@gmail.com,upwork,https://www.upwork.com/freelancers/~01abc,yes\n'
  return (
    <section className="grid2">
      <form className="card" onSubmit={go}>
        <h2>Import a CSV</h2>
        <p className="muted">For contacts you already own, for example a partner list or an export from your own sign-up form.</p>
        <input type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files[0] || null)} />
        <button disabled={!file || busy}>{busy ? 'Importing...' : 'Import'}</button>
        {err && <p className="err">{err}</p>}
        {res && <p className="ok">Added {res.added}, skipped {res.duplicates} duplicates, rejected {res.rejected}.{res.note?.includes('row') ? ` ${res.note.split(' | ').slice(1).join(' ')}` : ''}</p>}
      </form>
      <div className="card">
        <h2>File format</h2>
        <p className="muted">Columns: <code>platform</code> plus <code>username</code> and/or <code>gmail</code>. Optional: <code>profile_url</code>, <code>consent</code>.</p>
        <pre>{sample}</pre>
        <ul className="rules">
          <li>Only real <code>@gmail.com</code> addresses are kept.</li>
          <li>Dots and +tags count as the same inbox, so they are not saved twice.</li>
          <li>Profile links must be on the platform named in the row.</li>
        </ul>
        <button type="button" className="ghost small" onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([sample], { type: 'text/csv' })); a.download = 'template.csv'; a.click() }}>Download template</button>
      </div>
    </section>
  )
}

function Join() {
  const [f, setF] = useState({ username: '', gmail: '', platform: 'upwork', profile_url: '', consent: false })
  const [msg, setMsg] = useState(null)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const go = async (e) => {
    e.preventDefault(); setMsg(null)
    try {
      const r = await api.signup({ ...f, gmail: f.gmail || null, profile_url: f.profile_url || null })
      setMsg(r.status === 'added' ? ['ok', 'Thanks, you are on the list. You can remove yourself any time on the Opt out page.'] : ['ok', 'You are already on the list.'])
      if (r.status === 'added') setF({ username: '', gmail: '', platform: f.platform, profile_url: '', consent: false })
    } catch (x) { setMsg(['err', x.message]) }
  }
  return (
    <form className="card narrow" onSubmit={go}>
      <h2>Join the developer roster</h2>
      <p className="muted">Public sign-up page. Developers add themselves here.</p>
      <label>Username<input required value={f.username} onChange={set('username')} placeholder="your_username" /></label>
      <label>Gmail (optional)<input type="email" value={f.gmail} onChange={set('gmail')} placeholder="name@gmail.com" /></label>
      <label>Platform
        <select value={f.platform} onChange={set('platform')}>{PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}</select>
      </label>
      <label>Public profile link (optional)<input type="url" value={f.profile_url} onChange={set('profile_url')} placeholder={`https://www.${f.platform === 'other' ? 'example' : f.platform}.com/...`} /></label>
      <label className="check"><input type="checkbox" checked={f.consent} onChange={set('consent')} /> I agree to my username and Gmail being stored and used to contact me about work. I can opt out at any time.</label>
      <button disabled={!f.consent}>Join</button>
      {msg && <p className={msg[0]}>{msg[1]}</p>}
    </form>
  )
}

function OptOut() {
  const [f, setF] = useState({ gmail: '', username: '', platform: 'upwork' })
  const [msg, setMsg] = useState(null)
  const go = async (e) => {
    e.preventDefault(); setMsg(null)
    try {
      const r = await api.optout(f.gmail ? { gmail: f.gmail } : { username: f.username, platform: f.platform })
      setMsg(['ok', r.removed ? `Removed ${r.removed} record(s). Your details are deleted.` : 'No matching record found.'])
    } catch (x) { setMsg(['err', x.message]) }
  }
  return (
    <form className="card narrow" onSubmit={go}>
      <h2>Remove my details</h2>
      <p className="muted">Enter your Gmail, or your username and platform.</p>
      <label>Gmail<input type="email" value={f.gmail} onChange={(e) => setF({ ...f, gmail: e.target.value })} placeholder="name@gmail.com" /></label>
      <div className="or">or</div>
      <label>Username<input value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} disabled={!!f.gmail} /></label>
      <label>Platform
        <select value={f.platform} onChange={(e) => setF({ ...f, platform: e.target.value })} disabled={!!f.gmail}>{PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}</select>
      </label>
      <button disabled={!f.gmail && !f.username}>Remove me</button>
      {msg && <p className={msg[0]}>{msg[1]}</p>}
    </form>
  )
}

// Small non-blocking replacements for alert/confirm.
function alertBox(text) { return confirmBox(text, true) }
function confirmBox(text, onlyOk = false) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog')
    d.className = 'modal'
    d.innerHTML = `<p></p><div class="row end">${onlyOk ? '' : '<button class="ghost" value="no">Cancel</button>'}<button value="yes">OK</button></div>`
    d.querySelector('p').textContent = text
    d.addEventListener('click', (e) => { const v = e.target.value; if (v) { d.close(); d.remove(); resolve(v === 'yes') } })
    document.body.appendChild(d); d.showModal()
  })
}
