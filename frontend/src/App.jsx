import { useCallback, useEffect, useMemo, useState } from 'react'
import { Activity, Clock3, Globe2, Search, ShieldCheck, Trash2, ExternalLink, RotateCw, Users, Laptop, BarChart3, KeyRound, Plus, Copy, LockKeyhole, LogOut, Sun, Moon } from 'lucide-react'

const API = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '')

function hostname(url) {
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url }
}
function timeLabel(value) {
  if (!value) return '—'
  return new Date(value).toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}
function dateParam(value, end = false) {
  if (!value) return ''
  const date = new Date(`${value}T00:00:00`)
  if (end) date.setDate(date.getDate() + 1)
  return date.toISOString()
}

export default function App() {
  const [authState, setAuthState] = useState('checking')
  const [lightMode, setLightMode] = useState(() => localStorage.getItem('trailmark.adminTheme') === 'light')
  const [passwordDraft, setPasswordDraft] = useState('')
  const [bootstrapDraft, setBootstrapDraft] = useState('')
  const [showPasswordChange, setShowPasswordChange] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmNewPassword, setConfirmNewPassword] = useState('')
  const [view, setView] = useState('history')
  const [visits, setVisits] = useState([])
  const [summary, setSummary] = useState({ total_visits: 0, unique_sites: 0, top_sites: [] })
  const [domains, setDomains] = useState([])
  const [searches, setSearches] = useState({ engines: [], queries: [] })
  const [devices, setDevices] = useState([])
  const [employees, setEmployees] = useState([])
  const [filters, setFilters] = useState({ q: '', from: '', to: '', domain: '', employee_id: '', device_id: '', activity_type: '' })
  const [status, setStatus] = useState('disconnected')
  const [error, setError] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [newDevice, setNewDevice] = useState({ device_name: '', employee_id: '', windows_username: '' })
  const [newEmployee, setNewEmployee] = useState({ employee_code: '', display_name: '' })
  const [issuedToken, setIssuedToken] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    localStorage.removeItem('trailmark.adminKey')
  }, [])

  useEffect(() => {
    localStorage.setItem('trailmark.adminTheme', lightMode ? 'light' : 'dark')
  }, [lightMode])

  const query = useMemo(() => {
    const params = new URLSearchParams()
    if (filters.q.trim()) params.set('q', filters.q.trim())
    if (filters.from) params.set('from', dateParam(filters.from))
    if (filters.to) params.set('to', dateParam(filters.to, true))
    for (const key of ['domain', 'employee_id', 'device_id', 'activity_type']) if (filters[key]) params.set(key, filters[key])
    return params.toString()
  }, [filters])

  const api = useCallback(async (path, options = {}) => {
    const headers = { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers }
    const response = await fetch(`${API}${path}`, { ...options, credentials: 'include', headers })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) {
      const error = new Error(body.error || `Request failed (${response.status})`)
      error.status = response.status
      throw error
    }
    return body
  }, [])

  const load = useCallback(async () => {
    setStatus('loading')
    setError('')
    try {
      const suffix = query ? `?${query}` : ''
      const [visitRows, summaryData, domainRows, searchData, deviceRows, employeeRows] = await Promise.all([
        api(`/visits?limit=300${suffix ? `&${query}` : ''}`),
        api('/summary'),
        api(`/analytics/domains?limit=100${suffix ? `&${query}` : ''}`),
        api(`/analytics/searches${suffix}`),
        api('/devices'),
        api('/employees')
      ])
      setVisits(visitRows)
      setSummary(summaryData)
      setDomains(domainRows)
      setSearches(searchData)
      setDevices(deviceRows)
      setEmployees(employeeRows)
      setStatus('ready')
    } catch (err) {
      setStatus('offline')
      setError(err.message)
      if (err.status === 401) {
        setStatus('disconnected')
        setAuthState('login')
      }
    }
  }, [api, query])

  useEffect(() => {
    let active = true
    api('/auth/session')
      .then(session => {
        if (!active) return
        setAuthState(session.setup_required ? 'setup' : session.authenticated ? 'authenticated' : 'login')
        if (!session.authenticated) setStatus('disconnected')
      })
      .catch(err => {
        if (!active) return
        setAuthState('login')
        setStatus('offline')
        setError(err.message)
      })
    return () => { active = false }
  }, [api])

  useEffect(() => {
    if (authState !== 'authenticated') return
    const timer = setTimeout(() => load(), 250)
    return () => clearTimeout(timer)
  }, [authState, load])

  useEffect(() => {
    if (authState !== 'authenticated') return
    let timer
    const refresh = async () => {
      if (document.visibilityState === 'visible') await load()
      timer = setTimeout(refresh, 15000)
    }
    timer = setTimeout(refresh, 15000)
    return () => clearTimeout(timer)
  }, [authState, load])

  async function connectAdmin(event) {
    event.preventDefault()
    const isSetup = authState === 'setup'
    try {
      await api(isSetup ? '/auth/setup' : '/auth/login', {
        method: 'POST',
        body: JSON.stringify(isSetup
          ? { bootstrap_token: bootstrapDraft, password: passwordDraft }
          : { password: passwordDraft })
      })
      setPasswordDraft('')
      setBootstrapDraft('')
      setError('')
      setAuthState('authenticated')
    } catch (err) { setError(err.message) }
  }

  async function logoutAdmin() {
    try {
      await api('/auth/logout', { method: 'POST' })
      setAuthState('login')
      setStatus('disconnected')
      setError('')
    } catch (err) { setError(err.message) }
  }

  async function changeAdminPassword(event) {
    event.preventDefault()
    if (newPassword !== confirmNewPassword) {
      setError('The new passwords do not match.')
      return
    }
    try {
      await api('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword })
      })
      setShowPasswordChange(false)
      setAuthState('login')
      setStatus('disconnected')
      setCurrentPassword('')
      setNewPassword('')
      setConfirmNewPassword('')
      setError('Password changed. Sign in again with your new password.')
    } catch (err) { setError(err.message) }
  }

  function closePasswordChange() {
    setShowPasswordChange(false)
    setCurrentPassword('')
    setNewPassword('')
    setConfirmNewPassword('')
    setError('')
  }

  async function clearHistory() {
    try {
      await api('/visits', { method: 'DELETE' })
      setConfirmClear(false)
      await load()
    } catch (err) { setError(err.message) }
  }

  async function createDevice(event) {
    event.preventDefault()
    try {
      const result = await api('/devices', { method: 'POST', body: JSON.stringify(newDevice) })
      setIssuedToken(result.device_token)
      setCopied(false)
      setNewDevice({ device_name: '', employee_id: '', windows_username: '' })
      await load()
    } catch (err) { setError(err.message) }
  }

  async function createEmployee(event) {
    event.preventDefault()
    try {
      await api('/employees', { method: 'POST', body: JSON.stringify(newEmployee) })
      setNewEmployee({ employee_code: '', display_name: '' })
      await load()
    } catch (err) { setError(err.message) }
  }

  async function updateEmployee(employeeId, patch) {
    try {
      await api(`/employees/${employeeId}`, { method: 'PATCH', body: JSON.stringify(patch) })
      await load()
    } catch (err) { setError(err.message) }
  }

  async function deleteRecord() {
    if (!deleteTarget || deleting) return
    setDeleting(true)
    try {
      const collection = deleteTarget.type === 'employee' ? 'employees' : 'devices'
      await api(`/${collection}/${deleteTarget.id}`, { method: 'DELETE' })
      setDeleteTarget(null)
      await load()
    } catch (err) { setError(err.message) }
    finally { setDeleting(false) }
  }

  async function updateDevice(deviceId, patch) {
    try {
      await api(`/devices/${deviceId}`, { method: 'PATCH', body: JSON.stringify(patch) })
      await load()
    } catch (err) { setError(err.message) }
  }

  async function rotateDevice(deviceId) {
    try {
      const result = await api(`/devices/${deviceId}/rotate-token`, { method: 'POST' })
      setIssuedToken(result.device_token)
      setCopied(false)
      await load()
    } catch (err) { setError(err.message) }
  }

  async function copyToken(value = issuedToken) {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch (err) {
      setError(`Could not copy device token: ${err.message}`)
    }
  }

  const nav = [
    ['history', Clock3, 'Browsing activity'], ['domains', Globe2, 'Domain analytics'],
    ['searches', Search, 'Search activity'], ['employees', Users, 'Employees'], ['devices', Laptop, 'Devices']
  ]

  if (authState === 'checking') {
    return <div className={`auth-screen${lightMode ? ' light-mode' : ''}`}><section className="auth-card"><div className="eyebrow">TRAILMARK ADMIN</div><h1>Checking your session</h1><p>Please wait while Trailmark verifies your administrator session.</p></section></div>
  }

  if (authState !== 'authenticated') {
    const isSetup = authState === 'setup'
    return <div className={`auth-screen${lightMode ? ' light-mode' : ''}`}><form className="auth-card" onSubmit={connectAdmin}>
      <div className="auth-brand"><BrandMark /><span>trailmark<span className="brand-period">.</span></span></div>
      <div className="eyebrow">TRAILMARK ADMIN</div>
      <h1>{isSetup ? 'Set up administrator access' : 'Sign in to Trailmark'}</h1>
      <p>{isSetup
        ? 'Use the one-time setup token configured on the server, then choose an administrator password.'
        : 'Enter the administrator password to access the activity dashboard.'}</p>
      {isSetup && <label className="form-field"><span>One-time setup token</span><input type="password" value={bootstrapDraft} onChange={event => setBootstrapDraft(event.target.value)} autoComplete="off" required /></label>}
      <label className="form-field"><span>{isSetup ? 'Administrator password' : 'Password'}</span><input type="password" value={passwordDraft} onChange={event => setPasswordDraft(event.target.value)} autoComplete={isSetup ? 'new-password' : 'current-password'} minLength={isSetup ? 12 : undefined} maxLength={256} required /></label>
      <button className="primary-button" type="submit"><LockKeyhole size={15} /> {isSetup ? 'Set password' : 'Sign in'}</button>
      {error && <div className="form-error">{error}</div>}
    </form></div>
  }

  return <div className={`app-shell${lightMode ? ' light-mode' : ''}`}>
    <aside className="sidebar">
      <div className="brand"><BrandMark /><span>trailmark<span className="brand-period">.</span></span></div>
      <div className="side-label">ADMINISTRATION</div>
      <nav>{nav.map(([id, Icon, label]) => <button key={id} className={`nav-item ${view === id ? 'active' : ''}`} onClick={() => setView(id)}><Icon size={17} /><span>{label}</span>{id === 'history' && <span className="nav-count">{summary.total_visits}</span>}</button>)}</nav>
      <div className="side-bottom"><div className="privacy-card"><ShieldCheck size={18} /><div><strong>Server-side access</strong><p>Device tokens are separate from admin access.</p></div></div><div className="version">NEON POSTGRESQL · ADMIN</div></div>
    </aside>

    <main className="main-area">
      <header className="topbar"><div className="breadcrumb">Admin <span>/</span> <strong>{nav.find(item => item[0] === view)?.[2]}</strong></div><div className="connection"><i className={status === 'ready' ? 'dot online' : 'dot'} />{status === 'ready' ? 'Neon connected' : status === 'loading' ? 'Loading' : 'Backend unavailable'}<span className="auto-refresh-label">Auto refresh: 15s</span><button className="quiet-button theme-toggle" onClick={() => setLightMode(mode => !mode)} aria-pressed={lightMode} aria-label={lightMode ? 'Switch to dark mode' : 'Switch to light mode'} title={lightMode ? 'Switch to dark mode' : 'Switch to light mode'}>{lightMode ? <Moon size={14} /> : <Sun size={14} />}</button><button className="quiet-button" onClick={() => load()} aria-label="Refresh"><RotateCw size={14} /></button><button className="quiet-button" onClick={() => { setCurrentPassword(''); setNewPassword(''); setConfirmNewPassword(''); setError(''); setShowPasswordChange(true) }} title="Change password" aria-label="Change password"><KeyRound size={14} /></button><button className="quiet-button" onClick={logoutAdmin} title="Log out" aria-label="Log out"><LogOut size={14} /></button></div></header>
      <div className="content">
        {error && <div className="notice"><strong>Request issue</strong><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss">×</button></div>}
        <section className="page-heading"><div><div className="eyebrow">EMPLOYEE DEVICE ACTIVITY</div><h1>{nav.find(item => item[0] === view)?.[2]}</h1><p className="subtitle">Review browser activity, search trends, and enrolled devices.</p></div><button className="refresh-button" onClick={() => load()}><RotateCw size={16} /> Refresh</button></section>

        {view !== 'devices' && view !== 'employees' && <section className="filter-panel"><label className="search-box"><Search size={16} /><input value={filters.q} onChange={e => setFilters({ ...filters, q: e.target.value })} placeholder="Search domain, title, URL or query" /></label><select value={filters.domain} onChange={e => setFilters({ ...filters, domain: e.target.value })}><option value="">All domains</option>{domains.map(d => <option key={d.domain} value={d.domain}>{d.domain}</option>)}</select><select value={filters.employee_id} onChange={e => setFilters({ ...filters, employee_id: e.target.value })}><option value="">All employees</option>{employees.map(e => <option key={e.employee_id} value={e.employee_id}>{e.display_name} ({e.employee_code})</option>)}</select><select value={filters.device_id} onChange={e => setFilters({ ...filters, device_id: e.target.value })}><option value="">All devices</option>{devices.map(d => <option key={d.device_id} value={d.device_id}>{d.device_name}</option>)}</select><input type="date" aria-label="From date" value={filters.from} onChange={e => setFilters({ ...filters, from: e.target.value })} /><input type="date" aria-label="To date" value={filters.to} onChange={e => setFilters({ ...filters, to: e.target.value })} />{view === 'history' && <select value={filters.activity_type} onChange={e => setFilters({ ...filters, activity_type: e.target.value })}><option value="">All activity</option><option value="page">Pages</option><option value="search">Searches</option></select>}</section>}

        {view === 'history' && <>
          <section className="stats-grid"><Stat icon={Activity} label="Total visits" value={summary.total_visits} foot="Recorded page and search activity" /><Stat icon={Globe2} label="Unique sites" value={summary.unique_sites} foot="Distinct visited domains" /><Stat icon={Users} label="Enrolled devices" value={devices.filter(d => !d.revoked_at).length} foot="Active collection tokens" /></section>
          <section className="history-panel"><div className="panel-heading"><div><h2>Recent activity</h2><p>Complete URLs with paths, queries, and fragments when supplied by the browser</p></div><button className="clear-button" onClick={() => setConfirmClear(true)} disabled={!summary.total_visits}><Trash2 size={15} /> Clear all</button></div><div className="table-head activity-head"><span>PAGE / SEARCH</span><span>EMPLOYEE</span><span>DEVICE / BROWSER</span><span>ACTIVITY</span><span>LAST VISITED</span></div>{visits.length ? <div className="visit-list">{visits.map(v => <a className="visit-row activity-row" href={v.url} target="_blank" rel="noreferrer" key={v.id}><ActivityLogo visit={v} /><div className="visit-info"><div className="visit-title">{v.title || hostname(v.url)}</div><div className="visit-url" title={v.url}>{v.url}</div></div><div className="visit-device">{employees.find(e => e.employee_id === v.employee_id)?.display_name || (v.employee_id ? 'Historical employee' : 'Unassigned')}</div><div className="visit-device">{devices.find(d => d.device_id === v.device_id)?.device_name || v.device_hostname || 'Unknown'}<small className="visit-browser">{v.browser || 'Not reported'}</small></div><div className="activity-meta"><span className={`activity-pill ${v.activity_type}`}>{v.activity_type || 'page'}</span><div className="visit-time">{timeLabel(v.visited_at)}</div></div><ExternalLink className="external" size={14} /></a>)}</div> : <Empty message="No matching activity" detail="Adjust the filters or wait for a tracked browser to send a visit." />}</section>
        </>}

        {view === 'domains' && <section className="history-panel"><div className="panel-heading"><div><h2>Most visited domains</h2><p>Visits counted by normalized hostname, with employee and device attribution for the selected period</p></div></div><div className="table-head report-head"><span>DOMAIN</span><span>VISITS</span><span>DEVICES</span><span>EMPLOYEES</span><span>LAST VISITED</span></div>{domains.length ? domains.map(row => <div className="report-row" key={row.domain}><strong>{row.domain}</strong><span>{row.visits.toLocaleString()}</span><span>{row.devices}</span><span>{row.employees}</span><span>{timeLabel(row.last_visited)}</span></div>) : <Empty message="No domain activity" detail="Try a wider date range or clear a filter." />}</section>}

        {view === 'searches' && <div className="reports-grid"><section className="history-panel"><div className="panel-heading"><div><h2>Search engines</h2><p>Classified search visits by provider</p></div></div><div className="table-head two-head"><span>ENGINE</span><span>SEARCHES</span></div>{searches.engines.length ? searches.engines.map(row => <div className="report-row two-row" key={row.search_engine}><div className="report-identity"><ActivityLogo engine={row.search_engine} /><strong>{row.search_engine}</strong></div><span>{row.searches.toLocaleString()}</span></div>) : <Empty message="No classified searches" detail="Search visits will appear as devices report activity." />}</section><section className="history-panel"><div className="panel-heading"><div><h2>Top search queries</h2><p>Terms appear only when query-term capture is enabled in the extension.</p></div></div><div className="table-head two-head"><span>QUERY</span><span>SEARCHES</span></div>{searches.queries.length ? searches.queries.map((row, index) => <div className="report-row two-row query-row" key={`${row.search_query}-${index}`}><div className="report-identity"><ActivityLogo engine={row.search_engine} /><div><strong>{row.search_query}</strong><small>{row.search_engine} · {timeLabel(row.last_searched)}</small></div></div><span>{row.searches.toLocaleString()}</span></div>) : <Empty message="No query terms recorded" detail="Search activity may exist without captured query text." />}</section></div>}

        {view === 'employees' && <><section className="history-panel device-create"><div className="panel-heading"><div><h2>Register employee</h2><p>Employees are administrative records only; they do not receive Trailmark accounts.</p></div></div><form className="device-form" onSubmit={createEmployee}><label className="form-field"><span>Employee code</span><input required maxLength="80" value={newEmployee.employee_code} onChange={e => setNewEmployee({ ...newEmployee, employee_code: e.target.value })} /></label><label className="form-field"><span>Display name</span><input required maxLength="160" value={newEmployee.display_name} onChange={e => setNewEmployee({ ...newEmployee, display_name: e.target.value })} /></label><button className="primary-button"><Plus size={15} /> Register employee</button></form></section><section className="history-panel device-list"><div className="panel-heading"><div><h2>Employee records</h2><p>Deactivation preserves history. Deletion removes the employee, assigned devices, and related visits.</p></div></div>{employees.map(e => <div className="device-row" key={e.employee_id}><div className="device-name"><Users size={17} /><div><strong>{e.display_name}</strong><small>{e.employee_code} · {e.device_count} devices · {e.is_active ? 'Active' : 'Inactive'}</small></div></div><button className={e.is_active ? 'revoke-button' : 'clear-button'} onClick={() => updateEmployee(e.employee_id, { is_active: !e.is_active })}>{e.is_active ? 'Deactivate' : 'Reactivate'}</button><button className="revoke-button" onClick={() => setDeleteTarget({ type: 'employee', id: e.employee_id, name: e.display_name })}>Delete employee</button></div>)}</section></>}

        {view === 'devices' && <>
          <section className="history-panel device-create">
            <div className="panel-heading"><div><h2>Register device</h2><p>The collector detects Chrome or Edge and reports it with each visit.</p></div></div>
            <form className="device-form" onSubmit={createDevice}>
              <label className="form-field"><span>Device name</span><input required maxLength="120" value={newDevice.device_name} onChange={e => setNewDevice({ ...newDevice, device_name: e.target.value })} placeholder="e.g. Sales laptop" /></label>
              <label className="form-field"><span>Employee</span><select value={newDevice.employee_id} onChange={e => setNewDevice({ ...newDevice, employee_id: e.target.value })}><option value="">No employee assigned</option>{employees.filter(e => e.is_active).map(e => <option key={e.employee_id} value={e.employee_id}>{e.display_name} ({e.employee_code})</option>)}</select></label>
              <label className="form-field"><span>Windows account</span><input required maxLength="256" value={newDevice.windows_username} onChange={e => setNewDevice({ ...newDevice, windows_username: e.target.value })} placeholder="e.g. DOMAIN\\jdoe" /></label>
              <button className="primary-button"><Plus size={15} /> Enroll device</button>
            </form>
            {issuedToken && <div className="issued-token"><div><strong>Copy this device token now</strong><p>Provision this unique token via your organization’s browser policy. The server will not show it again.</p><code>{issuedToken}</code></div><button className="refresh-button" onClick={() => copyToken(issuedToken)}><Copy size={14} />{copied ? 'Copied' : 'Copy token'}</button><button className="quiet-button" onClick={() => setIssuedToken('')} aria-label="Hide token">×</button></div>}
          </section>
          <section className="history-panel device-list">
            <div className="panel-heading"><div><h2>Enrolled devices</h2><p>Deleting a device permanently removes its recorded visits.</p></div></div>
            {devices.length ? devices.map(d => <DeviceRow key={d.device_id} device={d} employees={employees.filter(e => e.is_active)} onSave={updateDevice} onRotate={rotateDevice} onDelete={device => setDeleteTarget({ type: 'device', id: device.device_id, name: device.device_name })} />) : <Empty message="No devices enrolled" detail="No browsers are enrolled yet." />}
          </section>
        </>}

        <div className="page-footer"><ShieldCheck size={14} /> Server-side PostgreSQL access <span>·</span> Device tokens are independently revocable</div>
      </div>
    </main>
    {showPasswordChange && <div className="modal-backdrop" onClick={closePasswordChange}><form className="modal password-change-modal" onClick={event => event.stopPropagation()} onSubmit={changeAdminPassword}><div className="modal-icon"><KeyRound size={19} /></div><h3>Change administrator password</h3><p>Changing your password signs out all active administrator sessions.</p><label className="form-field"><span>Current password</span><input type="password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} autoComplete="current-password" maxLength={256} required /></label><label className="form-field"><span>New password</span><input type="password" value={newPassword} onChange={event => setNewPassword(event.target.value)} autoComplete="new-password" minLength={12} maxLength={256} required /></label><label className="form-field"><span>Confirm new password</span><input type="password" value={confirmNewPassword} onChange={event => setConfirmNewPassword(event.target.value)} autoComplete="new-password" minLength={12} maxLength={256} required /></label>{error && <div className="form-error">{error}</div>}<div className="modal-actions"><button type="button" onClick={closePasswordChange}>Cancel</button><button type="submit" className="danger">Change password</button></div></form></div>}
    {confirmClear && <div className="modal-backdrop" onClick={() => setConfirmClear(false)}><div className="modal" onClick={e => e.stopPropagation()}><div className="modal-icon"><Trash2 size={19} /></div><h3>Clear all browsing activity?</h3><p>This permanently removes every recorded visit from the database.</p><div className="modal-actions"><button onClick={() => setConfirmClear(false)}>Cancel</button><button className="danger" onClick={clearHistory}>Clear all activity</button></div></div></div>}
    {deleteTarget && <div className="modal-backdrop" onClick={() => !deleting && setDeleteTarget(null)}><div className="modal" onClick={e => e.stopPropagation()}><div className="modal-icon"><Trash2 size={19} /></div><h3>Delete {deleteTarget.type}?</h3><p>{deleteTarget.type === 'employee' ? `Removing ${deleteTarget.name} permanently deletes the employee, all assigned devices, and their related visits.` : `Removing ${deleteTarget.name} permanently deletes the device and all visits recorded from it.`} This cannot be undone.</p><div className="modal-actions"><button disabled={deleting} onClick={() => setDeleteTarget(null)}>Cancel</button><button className="danger" disabled={deleting} onClick={deleteRecord}>{deleting ? 'Deleting...' : `Delete ${deleteTarget.type}`}</button></div></div></div>}
  </div>
}

function Stat({ icon: Icon, label, value, foot }) {
  return <div className="stat-card"><div className="stat-top"><span>{label}</span><span className="stat-icon violet"><Icon size={17} /></span></div><div className="stat-value">{Number(value || 0).toLocaleString()}</div><div className="stat-foot">{foot}</div></div>
}

function Empty({ message, detail }) {
  return <div className="empty-state"><div className="empty-icon"><BarChart3 size={22} /></div><strong>{message}</strong><p>{detail}</p></div>
}

function BrandMark() {
  return <span className="brand-mark" aria-hidden="true">
    <svg viewBox="0 0 32 32" fill="none">
      <path d="M16 3.5 26.5 9.6v12.8L16 28.5 5.5 22.4V9.6L16 3.5Z" />
      <path d="M11 20.7V11.3h4.8a3.1 3.1 0 0 1 0 6.2H11m4.2 0 5 3.2" />
    </svg>
  </span>
}

const searchEngineNames = { google: 'Google', bing: 'Bing', duckduckgo: 'DuckDuckGo', yahoo: 'Yahoo', brave: 'Brave Search', ecosia: 'Ecosia', yandex: 'Yandex' }
const searchEngineMarks = { google: 'G', bing: 'B', duckduckgo: 'D', yahoo: 'Y!', brave: 'Br', ecosia: 'E', yandex: 'Я' }

function ActivityLogo({ visit, engine }) {
  const key = (engine || (visit?.activity_type === 'search' ? visit.search_engine : '') || '').toLowerCase()
  const host = visit?.url ? hostname(visit.url) : ''
  const accessibleName = searchEngineNames[key] || (host ? `${host} website` : 'Website')
  const mark = searchEngineMarks[key] || host.replace(/^www\./, '').charAt(0).toUpperCase() || '•'
  return <span className={`activity-logo${key ? ' search-engine-logo' : ''}`} title={accessibleName} role="img" aria-label={accessibleName}>{mark}</span>
}

function DeviceRow({ device, employees, onSave, onRotate, onDelete }) {
  const [name, setName] = useState(device.device_name)
  const [employeeId, setEmployeeId] = useState(device.employee_id || '')
  const [windowsUsername, setWindowsUsername] = useState(device.windows_username || '')
  const [revoking, setRevoking] = useState(false)
  return <div className="device-row"><div className="device-name"><Laptop size={17} /><div><strong>{name}</strong><small>{device.employee_name || 'Unassigned'}{device.employee_code ? ` (${device.employee_code})` : ''} · {device.windows_username || 'Windows user not set'} · {device.browser || 'Browser not reported'} · {device.visit_count} visits · last seen {timeLabel(device.last_seen_at)}</small></div></div><label className="inline-field"><span>Device name</span><input value={name} onChange={e => setName(e.target.value)} onBlur={() => name !== device.device_name && onSave(device.device_id, { device_name: name })} /></label><label className="inline-field"><span>Employee</span><select value={employeeId} onChange={e => { setEmployeeId(e.target.value); onSave(device.device_id, { employee_id: e.target.value }) }}><option value="">Unassigned</option>{employees.map(e => <option key={e.employee_id} value={e.employee_id}>{e.display_name} ({e.employee_code})</option>)}</select></label><label className="inline-field"><span>Windows account</span><input value={windowsUsername} onChange={e => setWindowsUsername(e.target.value)} onBlur={() => windowsUsername !== (device.windows_username || '') && onSave(device.device_id, { windows_username: windowsUsername })} /></label><button className="refresh-button" onClick={() => onRotate(device.device_id)}>Rotate token</button><button className={device.revoked_at ? 'clear-button' : 'revoke-button'} disabled={revoking || Boolean(device.revoked_at)} onClick={async () => { setRevoking(true); await onSave(device.device_id, { revoked: true }) }}>{device.revoked_at ? 'Revoked' : 'Revoke token'}</button><button className="revoke-button" onClick={() => onDelete(device)}>Delete device</button></div>
}
