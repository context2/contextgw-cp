const $ = s => document.querySelector(s)
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]))
const pill = (t, c = '') => `<span class="pill ${c}">${esc(t)}</span>`
const short = m => esc(String(m).split('/').pop())
const num = n => Number(n || 0).toLocaleString()
const opts = (list, cur) => list.map(o => `<option ${o === cur ? 'selected' : ''}>${esc(o)}</option>`).join('')
const view = {page: 'overview', arg: null}
let timer

async function api(path, o = {}) {
  const r = await fetch('/api' + path, {headers: {'content-type': 'application/json'}, ...o, body: o.body && JSON.stringify(o.body)})
  const j = await r.json()
  if (!r.ok) throw new Error(j.detail || r.statusText)
  return j
}
function toast(m) {
  const t = $('#toast')
  t.textContent = m
  t.style.display = 'block'
  setTimeout(() => (t.style.display = 'none'), 3500)
}
async function act(fn, msg) {
  try { await fn(); toast(msg) } catch (e) { toast('Error: ' + e.message) }
  render()
}
function ask(title, body, onOk, label = 'Save') {
  const d = $('#dlg')
  d.innerHTML = `<h3 style="margin-top:0">${esc(title)}</h3>${body}<div class="row" style="margin-top:14px;justify-content:flex-end">
    <button onclick="$('#dlg').close()">Cancel</button><button class="p" id="ok">${label}</button></div>`
  d.showModal()
  $('#ok').onclick = async () => { try { await onOk(); d.close() } catch (e) { toast('Error: ' + e.message) } render() }
}
const go = (page, arg = null) => { view.page = page; view.arg = arg; render() }
const key = r => r.gateway + ':' + r.org_id
const gauge = (used, cap) => cap == null ? `${num(used)}` : `<div class="row" style="flex-wrap:nowrap"><div class="bar"><i style="width:${Math.min(100, cap ? used * 100 / cap : 100)}%;${used >= cap ? 'background:var(--bad)' : ''}"></i></div><span class="mono">${num(used)}/${num(cap)}</span></div>`

const pages = {
  async overview() {
    const o = await api('/overview')
    return `<h2>Overview</h2><p class="sub">Every gateway, tenant and organization, managed from one place.</p>
    <div class="cards">${[['Gateways', o.gateways.length], ['Tenants', o.tenants], ['Organizations', o.orgs],
      ['Monthly recurring', '$' + num(o.mrr)], ['Suspended', o.suspended], ['Out of sync', o.unsynced]]
      .map(([l, v]) => `<div class="card"><b>${v}</b><span>${l}</span></div>`).join('')}</div>
    <div class="panel"><h3>Gateways</h3>${gatewayTable(o.gateways)}</div>
    <div class="panel"><h3>Recent activity</h3>${auditTable(o.audit)}</div>`
  },
  async gateways() {
    const o = await api('/overview')
    return `<h2>Gateways</h2><p class="sub">Each gateway is a deployment this control plane signs calls to.</p>
    <div class="panel">${gatewayTable(o.gateways)}</div>
    <div class="panel"><h3>Register a gateway</h3><div class="row"><input id="gid" placeholder="id, e.g. us-1"><input id="gname" placeholder="Name">
      <input id="gurl" placeholder="https://gateway.example.com" size="30"><input id="greg" placeholder="Region"><input id="gsec" type="password" placeholder="Shared secret (32+ chars)">
      <button class="p" onclick="act(()=>api('/gateways',{method:'POST',body:{gateway_id:$('#gid').value,name:$('#gname').value,url:$('#gurl').value,region:$('#greg').value,secret:$('#gsec').value}}),'Gateway registered')">Register</button></div></div>`
  },
  async tenants() {
    const [t, g] = await Promise.all([api('/tenants'), api('/gateways')])
    return `<h2>Tenants</h2><p class="sub">A tenant is a customer. Its organizations live under it on one gateway.</p>
    <div class="panel"><table><tr><th>Tenant</th><th>Gateway</th><th>Plan</th><th>Organizations</th><th>Status</th><th>Sync</th></tr>
    ${t.tenants.map(x => `<tr class="link" onclick="go('tenant','${x.tenant_id}')"><td><b>${esc(x.name)}</b> <span class="mono">${esc(x.tenant_id)}</span></td><td>${esc(x.gateway)}</td>
      <td>${esc(x.plan_name)}</td><td>${x.orgs}</td><td>${x.status === 'active' ? pill('active', 'ok') : pill('suspended', 'bad')}</td><td>${x.synced ? pill('synced', 'ok') : pill('error', 'bad')}</td></tr>`).join('')}</table></div>
    <div class="panel"><h3>New tenant</h3><div class="row"><input id="tid" placeholder="handle, e.g. initech"><input id="tname" placeholder="Name">
      <select id="tgw">${opts(g.gateways.map(x => x.gateway_id))}</select><select id="tplan">${opts(['basic', 'pro'])}</select>
      <button class="p" onclick="act(()=>api('/tenants',{method:'POST',body:{tenant_id:$('#tid').value,name:$('#tname').value,gateway:$('#tgw').value,plan_id:$('#tplan').value}}),'Tenant created')">Create</button></div></div>`
  },
  async tenant(id) {
    const [{orgs}, cat] = await Promise.all([api('/orgs?tenant=' + id), api('/catalog')])
    const details = await Promise.all(orgs.map(o => api('/orgs/' + key(o))))
    const rows = details.sort((a, b) => (a.parent ? 1 : 0) - (b.parent ? 1 : 0) || a.org_id.localeCompare(b.org_id))
    return `<a class="back" onclick="go('tenants')">← Tenants</a><h2>${esc(id)}</h2><p class="sub">Organizations, live usage against plan limits, models and access.</p>
    <div class="panel"><div class="row" style="justify-content:space-between"><h3>Organizations</h3><button onclick="addOrg('${id}')">Add organization</button></div>
    <table><tr><th>Organization</th><th>Plan</th><th>Spaces</th><th>Documents</th><th>Tokens</th><th>Searches today</th><th>Embedder</th><th>Reranker</th><th>Status</th><th></th></tr>
    ${rows.map(r => {const l = r.live, g = l.gauges || {}, lim = r.plan.limits, k = key(r); return `<tr><td class="${r.parent ? 'ind' : ''}"><b>${esc(r.name)}</b><br><span class="mono">${esc(r.org_id)}</span></td>
      <td><select onchange="act(()=>api('/orgs/${k}',{method:'PATCH',body:{plan_id:this.value}}),'Plan changed')">${opts(Object.keys(cat.plans), r.plan_id)}</select></td>
      <td>${gauge(g.spaces, lim.spaces)}</td><td>${gauge(g.documents, lim.documents)}</td><td>${gauge(g.tokens, lim.tokens)}</td><td>${gauge((l.today || {}).searches, lim.searches_per_day)}</td>
      <td class="mono">${short(r.plan.models.embedder)}</td><td class="mono">${short(r.plan.models.reranker)}</td>
      <td>${r.status === 'active' ? pill('active', 'ok') : pill('suspended', 'bad')}${r.synced ? '' : pill('error', 'bad')}</td>
      <td class="row"><button onclick="editLimits('${k}')">Limits</button><button onclick="mint('${k}')">Token</button>
      <button onclick="act(()=>api('/orgs/${k}',{method:'PATCH',body:{status:'${r.status === 'active' ? 'suspended' : 'active'}'}}),'Status changed')">${r.status === 'active' ? 'Suspend' : 'Reactivate'}</button>
      <button class="d" onclick="del('${k}')">Delete</button></td></tr>`}).join('')}</table></div>`
  },
  async plans() {
    const c = await api('/catalog')
    return `<h2>Plans</h2><p class="sub">Edit a plan and it is pushed to every organization on it, on every gateway.</p><div class="grid2">
    ${Object.entries(c.plans).map(([id, p]) => `<div class="panel"><h3>${esc(p.name)} <span class="mono">${id}</span></h3>
      <label class="f">Price per month ($)<input id="${id}-price" type="number" value="${p.price}"></label>
      <label class="f">Cents per 1000 searches<input id="${id}-searches" type="number" min="0" value="${p.searches_per_1k_cents || 0}"></label>
      ${c.limits.map(l => `<label class="f">${l.replaceAll('_', ' ')}<input id="${id}-l-${l}" type="number" min="0" value="${p.limits[l] ?? ''}"></label>`).join('')}
      <label class="f">Intelligence<select id="${id}-f-intelligence">${opts(['true', 'false'], String(p.features.intelligence))}</select></label>
      <label class="f">Memory<select id="${id}-f-memory">${opts(['true', 'false'], String(p.features.memory))}</select></label>
      <label class="f">Connectors<input id="${id}-f-connectors" value="${esc([].concat(p.features.connectors).join(','))}"></label>
      <label class="f">Embedder<select id="${id}-m-embedder">${opts(c.models.embedder, p.models.embedder)}</select></label>
      <label class="f">Reranker<select id="${id}-m-reranker">${opts(c.models.reranker, p.models.reranker)}</select></label>
      <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="p" onclick="savePlan('${id}','${esc(p.name)}')">Save and push</button></div></div>`).join('')}</div>`
  },
  async models() {
    const [c, o] = await Promise.all([api('/catalog'), api('/orgs')])
    const form = kind => `<div class="panel"><h3>${kind === 'embedder' ? 'Embedder' : 'Reranker'}</h3><div class="row">Roll out
      <select id="to-${kind}">${opts(c.models[kind])}</select> to <select id="sc-${kind}" onchange="scopeTargets('${kind}')">${opts(['all', 'plan', 'tenant', 'gateway', 'org'])}</select>
      <select id="tg-${kind}" style="display:none"></select><button class="p" onclick="upgrade('${kind}')">Roll out</button></div>
      <table style="margin-top:10px">${Object.entries(o.orgs.reduce((m, r) => (m[r.plan.models[kind]] = (m[r.plan.models[kind]] || 0) + 1, m), {}))
        .map(([k, v]) => `<tr><td class="mono">${esc(k)}</td><td>${v} organizations</td></tr>`).join('')}</table></div>`
    window.scopes = {plan: Object.keys(c.plans), tenant: [...new Set(o.orgs.map(r => r.tenant))], gateway: [...new Set(o.orgs.map(r => r.gateway))], org: o.orgs.map(key)}
    return `<h2>Models</h2><p class="sub">Customers never pick models. A rollout reaches every organization it names, on every gateway.</p>${form('embedder')}${form('reranker')}`
  },
  async plugins() {
    const p = await api('/plugins')
    return `<h2>Plugins</h2><p class="sub">Modules are installed on each gateway from here only. The list is what each gateway reports.</p>` + Object.entries(p.gateways).map(([gid, g]) => g.error
      ? `<div class="panel"><h3>${esc(gid)}</h3><p>${esc(g.error)}</p>${Object.keys(g.wanted).length ? `<p class="sub">Waiting for the gateway: ${esc(Object.keys(g.wanted).join(', '))}</p>` : ''}</div>`
      : `<div class="panel"><h3>${esc(gid)} ${g.install_enabled ? '' : pill('installs off on this gateway', 'warn')}</h3><table><tr><th>Module</th><th>Description</th><th>Installed</th><th>Latest</th><th></th></tr>
      ${g.extras.map(m => `<tr><td><b>${esc(m.title || m.name)}</b><br><span class="mono">${esc(m.name)}</span></td><td>${esc(m.description)}</td>
        <td>${m.installed ? pill(m.version || 'installed', 'ok') : '—'}${m.active ? pill('in use') : ''}</td><td>${esc(m.latest || '')}</td>
        <td class="row">${m.installed ? `${m.latest && m.latest !== m.version ? `<button onclick="plug('${gid}','${m.name}','update')">Update</button>` : ''}${m.active ? '' : `<button class="d" onclick="plug('${gid}','${m.name}','uninstall')">Remove</button>`}`
          : `<button ${g.install_enabled ? '' : 'disabled'} onclick="plug('${gid}','${m.name}','install')">Install</button>`}</td></tr>`).join('')}</table></div>`).join('')
  },
  async billing() {
    const b = await api('/billing')
    return `<h2>Billing</h2><p class="sub">Invoice preview for ${b.month}: plan price plus priced usage. ${b.stripe ? 'Invoices are created in Stripe.' : 'Stripe is not configured (CP_STRIPE_KEY), so invoices cannot be created.'}</p>
    <div class="cards"><div class="card"><b>$${num(b.total)}</b><span>Expected this month</span></div></div>
    <div class="panel"><table><tr><th>Tenant</th><th>Plan</th><th>Status</th><th>Base</th><th>Requests</th><th>Searches</th><th>Errors</th><th>Total</th><th>Invoice</th></tr>
    ${b.invoices.map(i => `<tr><td><b>${esc(i.name)}</b></td><td>${esc(i.plan)}</td><td>${i.status === 'active' ? pill('active', 'ok') : pill('suspended', 'bad')}</td><td>$${num(i.base)}</td>
      <td>${num(i.usage.requests)}</td><td>${num(i.usage.searches)}</td><td>${num(i.usage.errors)}</td><td>$${num(i.total)}</td>
      <td>${i.invoice ? `${pill(i.invoice.status, 'ok')} ${i.invoice.url ? `<a href="${esc(i.invoice.url)}" target="_blank" rel="noopener">open</a>` : esc(i.invoice.id)}`
        : `<button ${b.stripe ? '' : 'disabled'} onclick="act(()=>api('/billing/${i.tenant_id}/invoice',{method:'POST'}),'Invoice created')">Create invoice</button>`}</td></tr>`).join('')}</table></div>`
  },
  async usage() {
    const u = await api('/usage')
    const max = Math.max(1, ...u.usage.map(r => r.counts.requests || 0))
    return `<h2>Usage</h2><p class="sub">Daily counts pulled from every gateway. Counts only, never content.</p>
    <div class="panel"><table><tr><th>Day</th><th>Gateway</th><th>Organization</th><th>Requests</th><th></th><th>Searches</th><th>Reads</th><th>Writes</th><th>Errors</th></tr>
    ${u.usage.map(r => `<tr><td>${r.day}</td><td>${esc(r.gateway)}</td><td>${esc(r.org)}</td><td>${num(r.counts.requests)}</td><td><div class="bar"><i style="width:${(r.counts.requests || 0) * 100 / max}%"></i></div></td>
      <td>${num(r.counts.searches)}</td><td>${num(r.counts.reads)}</td><td>${num(r.counts.writes)}</td><td>${num(r.counts.errors)}</td></tr>`).join('') || '<tr><td>No usage yet</td></tr>'}</table></div>`
  },
  async audit() {
    const o = await api('/overview?audit=200')
    return `<h2>Audit</h2><p class="sub">Every change made from this console.</p><div class="panel">${auditTable(o.audit)}</div>`
  },
}

function gatewayTable(list) {
  return `<table><tr><th>Name</th><th>URL</th><th>Region</th><th>State</th><th>Managed</th><th>Orgs</th><th></th></tr>
  ${list.map(g => `<tr><td>${esc(g.name)} <span class="mono">${esc(g.gateway_id)}</span></td><td class="mono">${esc(g.url)}</td><td>${esc(g.region)}</td>
    <td>${g.up ? pill('up ' + g.version, 'ok') : pill('down', 'bad')}</td><td>${g.connected ? pill('connected', 'ok') : pill('not connected', 'warn')}</td><td>${g.orgs}</td>
    <td>${g.up ? `<button onclick="act(()=>api('/gateways/${g.gateway_id}/connect?on=${!g.connected}',{method:'POST'}),'${g.connected ? 'Disconnected' : 'Connected'}')">${g.connected ? 'Disconnect' : 'Connect'}</button>` : ''}</td></tr>`).join('')}</table>`
}
const auditTable = rows => `<table>${rows.map(a => `<tr><td class="mono">${a.at.replace('T', ' ')}</td><td>${esc(a.actor)}</td><td>${esc(a.action)}</td><td>${esc(a.subject)}</td><td>${esc(a.detail)}</td></tr>`).join('') || '<tr><td>Nothing yet</td></tr>'}</table>`

function scopeTargets(kind) {
  const scope = $('#sc-' + kind).value, t = $('#tg-' + kind)
  t.style.display = scope === 'all' ? 'none' : ''
  t.innerHTML = opts(window.scopes[scope] || [])
}
const upgrade = kind => act(() => api('/models/upgrade', {method: 'POST', body: {kind, to: $('#to-' + kind).value, scope: $('#sc-' + kind).value,
  target: $('#sc-' + kind).value === 'all' ? null : $('#tg-' + kind).value}}), 'Rollout applied')
const plug = (g, n, action) => act(() => api(`/gateways/${g}/plugins`, {method: 'POST', body: {name: n, action}}), 'Module ' + action + ' sent')
function savePlan(id, name) {
  const g = x => $(`#${id}-${x}`).value
  const limits = Object.fromEntries([...document.querySelectorAll(`[id^="${id}-l-"]`)].filter(e => e.value !== '').map(e => [e.id.slice(id.length + 3), Number(e.value)]))
  const conn = g('f-connectors').trim()
  act(() => api('/plans/' + id, {method: 'PUT', body: {name, price: Number(g('price')), searches_per_1k_cents: Number(g('searches')), limits, models: {embedder: g('m-embedder'), reranker: g('m-reranker')},
    features: {intelligence: g('f-intelligence') === 'true', memory: g('f-memory') === 'true', connectors: conn === '*' ? '*' : conn.split(',').map(s => s.trim()).filter(Boolean)}}}), 'Plan saved and pushed')
}
const addOrg = tenant => ask('Add organization', `<label class="f">Handle<input id="n-id"></label><label class="f">Name<input id="n-name"></label>`,
  () => api('/orgs', {method: 'POST', body: {org_id: $('#n-id').value, name: $('#n-name').value, tenant}}), 'Create')
async function editLimits(k) {
  const r = await api('/orgs/' + k), c = await api('/catalog')
  ask('Limits for ' + r.name, c.limits.map(l => `<label class="f">${l.replaceAll('_', ' ')}<input id="lim-${l}" type="number" min="0" value="${r.plan.limits[l] ?? ''}"></label>`).join(''),
    () => api('/orgs/' + k, {method: 'PATCH', body: {limits: Object.fromEntries(c.limits.filter(l => $('#lim-' + l).value !== '').map(l => [l, Number($('#lim-' + l).value)]))}}))
}
const mint = k => ask('Mint a token', `<label class="f">Subject<input id="t-sub" value="first-admin"></label><label class="f">Role<select id="t-role">${opts(['admin', 'developer', 'member'])}</select></label>`,
  async () => {
    const out = await api(`/orgs/${k}/tokens`, {method: 'POST', body: {subject: $('#t-sub').value, role: $('#t-role').value}})
    setTimeout(() => ask('Token (shown once)', `<pre>${esc(out.token)}</pre>`, async () => {}, 'Done'), 50)
  }, 'Mint')
const del = k => ask('Delete organization', `<p>Delete <b>${esc(k)}</b> from the gateway and this console? Its spaces must be removed first.</p>`, () => api('/orgs/' + k, {method: 'DELETE'}), 'Delete')

async function render() {
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.dataset.p === (view.page === 'tenant' ? 'tenants' : view.page)))
  try { $('#main').innerHTML = await pages[view.page](view.arg) } catch (e) { $('#main').innerHTML = `<p>${esc(e.message)}</p>` }
  if (view.page === 'models') ['embedder', 'reranker'].forEach(scopeTargets)
}
document.querySelectorAll('nav a').forEach(a => (a.onclick = () => go(a.dataset.p)))
api('/me').then(m => { if (m.sub) $('nav small').insertAdjacentHTML('afterend', `<small>${esc(m.sub)} · ${esc(m.role)}${m.auth ? ' · <a href="/auth/logout">sign out</a>' : ''}</small>`) })
render()
timer = setInterval(() => { if (!$('#dlg').open && ['overview', 'usage'].includes(view.page)) render() }, 15000)
