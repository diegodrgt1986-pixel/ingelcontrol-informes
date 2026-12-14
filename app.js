(() => {
'use strict';
const B = window.BRAND;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
const pad = n => String(n).padStart(2, '0');
const fmt = t => { const d = new Date(t); return `${pad(d.getDate())}/${pad(d.getMonth()+1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fmtD = t => { const d = new Date(t); return `${pad(d.getDate())}/${pad(d.getMonth()+1)}/${d.getFullYear()}`; };
const toast = m => { const t = $('#toast'); t.textContent = m; t.className = 'show'; clearTimeout(toast.h); toast.h = setTimeout(() => t.className = '', 2800); };
const ROLE = { admin: 'Administrador', supervisor: 'Supervisor', tec: 'Técnico', cli: 'Cliente' };
const TIPOS = ['Mantenimiento preventivo', 'Mantenimiento correctivo', 'Inspección / termografía', 'Instalación'];
const PRIO = ['Baja', 'Media', 'Alta'];
const STAT = { revision: ['En revisión', 'o'], aprobado: ['Aprobado', 'g'], devuelto: ['Devuelto', 'r'] };
const isStaff = u => u && (u.role === 'admin' || u.role === 'supervisor');

/* ---------- Supabase (REST) ---------- */
const SB = B.supabaseUrl, KEY = B.supabaseKey, TK = 'sb-' + B.id;
let tok = null; try { tok = JSON.parse(localStorage.getItem(TK) || 'null'); } catch (e) {}
const setTok = t => { tok = t; if (t) localStorage.setItem(TK, JSON.stringify(t)); else localStorage.removeItem(TK); };
const tokFrom = j => ({ access_token: j.access_token, refresh_token: j.refresh_token, exp: Date.now() + (j.expires_in - 60) * 1000, uid: j.user.id });
let refreshing = null;
function refreshTok() {
  if (!refreshing) refreshing = fetch(`${SB}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: tok.refresh_token }) })
    .then(async r => { const j = await r.json(); if (!r.ok) { if (r.status >= 400 && r.status < 500) setTok(null); throw new Error(j.msg || j.error_description || 'Sesión vencida'); } setTok(tokFrom(j)); })
    .finally(() => refreshing = null);
  return refreshing;
}
async function api(path, o = {}, anon) {
  if (!anon && tok && Date.now() > tok.exp) await refreshTok();
  const h = { apikey: KEY, ...(o.headers || {}) };
  if (!anon && tok) h.Authorization = 'Bearer ' + tok.access_token;
  const r = await fetch(SB + path, { ...o, headers: h });
  if (!r.ok) {
    let m; try { const j = await r.clone().json(); m = j.message || j.msg || j.error_description || j.error; } catch (e) {}
    const err = new Error(m || ('Error ' + r.status)); err.status = r.status; throw err;
  }
  return r;
}
async function rest(method, path, body, prefer, anon) {
  const r = await api('/rest/v1/' + path, { method, headers: { 'Content-Type': 'application/json', Prefer: prefer || 'return=representation' }, body: body === undefined ? undefined : JSON.stringify(body) }, anon);
  const t = await r.text(); return t ? JSON.parse(t) : null;
}
const rpc = (fn, args, anon) => rest('POST', 'rpc/' + fn, args || {}, undefined, anon);
const errMsg = e => {
  const m = String(e && e.message || e);
  if (/Failed to fetch|NetworkError|Load failed|network/i.test(m)) return 'Sin conexión a internet';
  if (/Invalid login/i.test(m)) return 'Usuario o contraseña incorrectos';
  if (/already registered/i.test(m)) return 'Ese usuario ya existe';
  if (/Database error saving/i.test(m)) return 'Invitación no válida o ya usada';
  if (/row-level security|permission denied/i.test(m)) return 'No tienes permiso o tu acceso fue retirado';
  if (/Password should|Clave muy corta/i.test(m)) return 'La contraseña debe tener al menos 6 caracteres';
  return m;
};
const slug = s => s.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '.').replace(/[^a-z0-9._-]/g, '');
const mail = u => u + '@informes.app';

/* ---------- estado ---------- */
let S = { users: [], reports: [], novs: [], cfg: {}, invites: [] };
let view = 'loading', cur = null, draft = null, pdfBlob = {}, sigTarget = null, joinInfo = null, joinCode = null, bootErr = '';
const me = () => tok && S.users.find(u => u.id === tok.uid);
const brand = () => B.editable
  ? { name: S.cfg.company || B.name, color: S.cfg.color || B.color, logo: S.cfg.logo || null }
  : { name: B.name, color: B.color, logo: null };
const logoSrc = () => brand().logo || B.logo;
const expired = u => u.exp && Date.now() > u.exp;
const appLink = () => location.origin + location.pathname;
const wa = (phone, text) => `https://wa.me/${String(phone || '').replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;

const profFrom = p => ({ id: p.id, name: p.name, username: p.username, role: p.role, phone: p.phone || '', active: p.active, exp: p.exp ? Date.parse(p.exp) : 0 });
const REP_COLS = 'id,num,tec_id,tecnico,client_id,cliente,instalacion,tipo,ubicacion,resumen,estado,proxima,recs,photos,nov_id,status,note,approved_name,created_at,updated_at';
const repFrom = x => ({ id: x.id, num: x.num, tecId: x.tec_id, tecnico: x.tecnico, clientId: x.client_id, cliente: x.cliente, instalacion: x.instalacion, tipo: x.tipo, ubicacion: x.ubicacion || '',
  resumen: x.resumen || '', estado: x.estado, proxima: x.proxima || '', recs: x.recs || [], photos: x.photos || [], novId: x.nov_id, status: x.status, note: x.note || '', approvedName: x.approved_name || '',
  fecha: Date.parse(x.created_at), upd: x.updated_at });
const novFrom = x => ({ id: x.id, num: x.num, cid: x.client_id, cn: x.cn, eq: x.eq, d: x.d, u: x.urg, estado: x.estado, to: x.assigned_to, photos: x.photos || [], dt: Date.parse(x.created_at) });

async function load() {
  const prof = (await rest('GET', 'profiles?select=*&order=created_at')).map(profFrom);
  S.users = prof;
  const u = me();
  if (!u) { logout('Tu cuenta no existe o fue eliminada'); return false; }
  if (!u.active) { logout('Tu acceso fue desactivado por el administrador'); return false; }
  if (expired(u)) { logout('Tu acceso venció. Pide uno nuevo al administrador'); return false; }
  const [r, n, s, i] = await Promise.all([
    rest('GET', `reports?select=${REP_COLS}&order=created_at.desc`),
    rest('GET', 'novs?select=*&order=created_at.desc'),
    rest('GET', 'settings?select=*'),
    u.role === 'admin' ? rest('GET', 'invites?select=*&used_at=is.null&order=created_at.desc') : Promise.resolve([])]);
  S.reports = r.map(repFrom); S.novs = n.map(novFrom); S.invites = i;
  const c = s.find(x => x.key === 'cfg'); S.cfg = c ? c.value : {};
  return true;
}
function logout(msg) {
  setTok(null); S = { users: [], reports: [], novs: [], cfg: {}, invites: [] }; pdfBlob = {}; draft = null; view = 'login'; joinInfo = null;
  if (msg) toast(msg); render();
}

/* ---------- fotos ---------- */
function resize(file, max = 1280, q = 0.72) {
  return new Promise(ok => {
    const r = new FileReader();
    r.onload = () => { const im = new Image(); im.onload = () => {
      const k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas');
      c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); ok(c.toDataURL('image/jpeg', q)); };
      im.src = r.result; };
    r.readAsDataURL(file);
  });
}
const imgSize = d => new Promise(ok => { const i = new Image(); i.onload = () => ok([i.width, i.height]); i.onerror = () => ok([1, 1]); i.src = d; });
const blobData = b => new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); });
const urlData = async u => blobData(await (await fetch(u)).blob());
const pBlob = {}, pUrl = {};
function photoBlob(path) {
  if (!pBlob[path]) pBlob[path] = api('/storage/v1/object/authenticated/fotos/' + path).then(r => r.blob()).catch(e => { delete pBlob[path]; throw e; });
  return pBlob[path];
}
const photoData = async path => blobData(await photoBlob(path));
async function upload(path, dataUrl) {
  const blob = await (await fetch(dataUrl)).blob();
  await api('/storage/v1/object/fotos/' + path, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
}
async function rmPhotos(paths) {
  paths = paths.filter(Boolean); if (!paths.length) return;
  try { await api('/storage/v1/object/fotos', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: paths }) }); } catch (e) {}
}
function hydrate() {
  document.querySelectorAll('img[data-sp]:not([src])').forEach(async im => {
    const p = im.dataset.sp;
    try { if (!pUrl[p]) pUrl[p] = URL.createObjectURL(await photoBlob(p)); im.src = pUrl[p]; } catch (e) {}
  });
}
const thumb = p => p.data ? `<img src="${p.data}">` : `<img data-sp="${esc(p.path)}">`;

/* ---------- navegación ---------- */
const pendCount = () => S.reports.filter(r => r.status === 'revision').length;
function nav() {
  const u = me(), pc = pendCount(), pl = 'Revisar' + (pc ? ` (${pc})` : '');
  return ({
    admin: [['nov', '🔔', 'Novedades'], ['pend', '✅', pl], ['new', '📷', 'Informe'], ['fold', '📁', 'Clientes'], ['usr', '👥', 'Usuarios'], ['cfg', '⚙️', 'Ajustes']],
    supervisor: [['pend', '✅', pl], ['nov', '🔔', 'Novedades'], ['new', '📷', 'Informe'], ['fold', '📁', 'Clientes']],
    tec: [['home', '📋', 'Órdenes'], ['new', '📷', 'Informe'], ['rep', '📄', 'Mis informes']],
    cli: [['cnew', '➕', 'Reportar'], ['cmine', '📋', 'Mis novedades'], ['crep', '📄', 'Informes']]
  })[u.role];
}
const LISTS = ['nov', 'pend', 'rep', 'fold', 'usr', 'home', 'cmine', 'crep'];
function go(v, c) {
  view = v; cur = c ?? null; if (v === 'new' && !draft) draft = newDraft(); render(); scrollTo(0, 0);
  if (LISTS.includes(v)) load().then(ok => { if (ok && view === v) render(); }).catch(() => {});
}
function newDraft(nov) {
  const u = me();
  return { id: uuid(), cliente: nov?.cn || '', clientId: nov?.cid || '', instalacion: nov?.eq || '', tipo: nov ? TIPOS[1] : TIPOS[0], ubicacion: '', resumen: nov?.d || '',
    estado: 'Conforme', proxima: '', recs: [{ t: '', p: 'Media' }], photos: [], sigTec: '', sigCli: '', novId: nov?.id || null, tecId: u?.id, removed: [] };
}

/* ---------- vistas ---------- */
function header() {
  const u = me(), b = brand();
  return `<div class="hdr"><img src="${logoSrc()}" alt=""><div class="ti"><b>${esc(b.name)}</b><small>${u ? esc(u.name) + ' · ' + ROLE[u.role] : (B.tagline || '')}</small></div>${u ? '<button class="out" data-a="reload">↻</button><button class="out" data-a="mypass">🔑</button><button class="out" data-a="logout">Salir</button>' : ''}</div>`;
}
function navbar() {
  const u = me(); if (!u) return '';
  return '<nav>' + nav().map(([k, i, t]) => `<button data-a="go" data-v="${k}" class="${view === k ? 'on' : ''}"><span>${i}</span>${t}</button>`).join('') + '</nav>';
}
function vLoading() { return `<div class="login"><img src="${logoSrc()}" alt=""><p class="muted">Cargando…</p></div>`; }
function vErr() { return `<div class="login"><img src="${logoSrc()}" alt=""><h3>No se pudo conectar</h3><p class="muted">${esc(bootErr)}</p><button class="btn" data-a="retry">Reintentar</button><button class="btn sec" data-a="logout">Salir</button></div>`; }
function vSetup() {
  return `<div class="login"><img src="${logoSrc()}" alt=""><h2>Configuración inicial</h2><p class="muted">Crea la cuenta del administrador.</p>
  ${B.editable ? '<label class="l" style="text-align:left">Nombre de tu empresa</label><input id="s_co" placeholder="Mi Empresa S.A.">' : ''}
  <label class="l" style="text-align:left">Tu nombre de usuario</label><input id="s_n" placeholder="Ej: admin" autocapitalize="none">
  <label class="l" style="text-align:left">Contraseña (mínimo 6 caracteres)</label><input id="s_p" type="password" autocomplete="new-password">
  <label class="l" style="text-align:left">Tu WhatsApp (con código de país, ej: 593999999999)</label><input id="s_w" inputmode="tel" placeholder="593...">
  <button class="btn" data-a="setup">Crear administrador</button></div>`;
}
function vLogin() {
  return `<div class="login"><img src="${logoSrc()}" alt=""><h2>${esc(brand().name)}</h2><p class="muted">${esc(B.tagline || 'Informes de mantenimiento eléctrico')}</p>
  <label class="l" style="text-align:left">Usuario</label><input id="l_n" autocomplete="username" autocapitalize="none" placeholder="Tu nombre de usuario">
  <label class="l" style="text-align:left">Contraseña</label><input id="l_p" type="password" autocomplete="current-password">
  <button class="btn" data-a="login">Ingresar</button>
  <p class="muted" style="margin-top:14px">El acceso lo autoriza el administrador.</p></div>`;
}
function vJoin() {
  if (!joinInfo) return `<div class="login"><img src="${logoSrc()}" alt=""><h3>Invitación no válida</h3><p class="muted">El enlace venció o ya fue usado. Pide uno nuevo al administrador.</p><button class="btn sec" data-a="tologin">Ir a ingresar</button></div>`;
  return `<div class="login"><img src="${logoSrc()}" alt=""><h2>Hola, ${esc(joinInfo.name)}</h2><p class="muted">Te invitaron como <b>${ROLE[joinInfo.role]}</b>. Tu usuario será <b>${esc(joinInfo.username)}</b>. Crea tu contraseña.</p>
  <label class="l" style="text-align:left">Contraseña (mínimo 6 caracteres)</label><input id="j_p" type="password" autocomplete="new-password">
  <label class="l" style="text-align:left">Repite la contraseña</label><input id="j_p2" type="password" autocomplete="new-password">
  <button class="btn" data-a="join">Crear mi acceso</button></div>`;
}

function repItem(r) {
  const u = me(), c = r.estado === 'Conforme' ? 'g' : r.estado === 'Observado' ? 'o' : 'r', [st, sc] = STAT[r.status];
  return `<div class="card"><div class="row"><b>${esc(r.num)}</b><span class="sp"></span><span class="tag ${sc}">${st}</span> <span class="tag ${c}">${esc(r.estado)}</span></div>
  <div>${esc(r.cliente)} · ${esc(r.instalacion)}</div><div class="muted">${fmt(r.fecha)} · ${esc(r.tecnico)} · ${r.photos.length} fotos</div>
  ${r.status === 'devuelto' ? `<div class="note"><b>Devuelto:</b> ${esc(r.note || 'Revisa y vuelve a enviar')}</div>` : ''}
  <button class="btn sm" data-a="pdf" data-id="${r.id}">📄 Ver PDF</button>
  ${u.role === 'tec' && r.status === 'devuelto' ? `<button class="btn sm sec" data-a="edit" data-id="${r.id}">✏️ Corregir y reenviar</button>` : ''}
  ${u.role === 'admin' ? `<button class="btn sm red" data-a="delrep" data-id="${r.id}">🗑 Eliminar</button>` : ''}</div>`;
}

function vHome() {
  const u = me();
  const ord = S.novs.filter(n => n.to === u.id && n.estado !== 'resuelta');
  const mine = S.reports.filter(r => r.tecId === u.id).slice(0, 5);
  return `<h3>Órdenes asignadas</h3>` + (ord.length ? ord.map(n => `<div class="card"><div class="row"><b>${esc(n.cn)}</b><span class="sp"></span><span class="tag ${n.u === 'Alta' ? 'r' : n.u === 'Media' ? 'o' : 'g'}">${esc(n.u)}</span></div>
    <div>${esc(n.eq)}</div><div class="muted">${esc(n.d)}</div>${n.photos.length ? `<div class="photos">${n.photos.map(p => thumb(p)).join('')}</div>` : ''}<button class="btn sm" data-a="startnov" data-id="${n.id}">📷 Iniciar informe</button></div>`).join('') : '<p class="muted">No tienes órdenes pendientes.</p>')
    + `<button class="btn" data-a="go" data-v="new">+ Nuevo informe</button><h3 style="margin-top:20px">Mis últimos informes</h3>` + (mine.map(repItem).join('') || '<p class="muted">Aún no hay informes.</p>');
}

function vNew() {
  const d = draft, u = me(), clients = S.users.filter(x => x.role === 'cli' && x.active);
  return `<h3>${d.edit ? 'Corregir informe' : 'Nuevo informe'}</h3>
  ${u.role === 'tec' ? '<div class="note">Tu informe pasará a revisión del supervisor antes de llegar al cliente.</div>' : ''}
  <label class="l">Cliente (el informe se guarda en su carpeta)</label><input data-f="cliente" list="dl_cli" value="${esc(d.cliente)}" placeholder="Escribe o elige el cliente"><datalist id="dl_cli">${folders().map(f => `<option value="${esc(f.name)}">`).join('')}</datalist>
  ${clients.length ? `<label class="l">Cuenta del cliente en la app (para que vea su informe aprobado)</label><select data-f="clientId"><option value="">— sin cuenta —</option>${clients.map(c => `<option value="${c.id}" ${c.id === d.clientId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>` : ''}
  <label class="l">Instalación / equipo</label><input data-f="instalacion" value="${esc(d.instalacion)}" placeholder="Ej: Planta Norte – Tablero principal">
  <label class="l">Tipo de trabajo</label><select data-f="tipo">${TIPOS.map(t => `<option ${t === d.tipo ? 'selected' : ''}>${t}</option>`).join('')}</select>
  <label class="l">Ubicación</label><input data-f="ubicacion" value="${esc(d.ubicacion)}" placeholder="Dirección o sector">
  <label class="l">Fotos (solo cámara)</label>
  <div class="photos">${d.photos.map((p, i) => `<div class="ph">${thumb(p)}<button class="x" data-a="delph" data-i="${i}">✕</button><input data-pc="${i}" value="${esc(p.cap)}" placeholder="Descripción de la foto"></div>`).join('')}
  <div class="add" data-a="cam"><b>＋</b>📷 Tomar foto</div></div>
  <label class="l">Estado general</label>
  <div class="seg">${[['Conforme', 'g'], ['Observado', 'o'], ['Crítico', 'r']].map(([s, c]) => `<button data-a="estado" data-s="${s}" class="${d.estado === s ? 'on ' + c : ''}">${s}</button>`).join('')}</div>
  <label class="l">Resumen (editable)</label><textarea data-f="resumen" placeholder="Describe brevemente el trabajo realizado y lo encontrado">${esc(d.resumen)}</textarea>
  <label class="l">Próxima revisión</label><input type="date" data-f="proxima" value="${esc(d.proxima)}">
  <label class="l">Recomendaciones (editables)</label>
  ${d.recs.map((r, i) => `<div class="rec"><input data-rt="${i}" value="${esc(r.t)}" placeholder="Recomendación"><select data-rp="${i}">${PRIO.map(p => `<option ${p === r.p ? 'selected' : ''}>${p}</option>`).join('')}</select><button class="x" data-a="delrec" data-i="${i}">✕</button></div>`).join('')}
  <button class="btn sec sm" data-a="addrec">＋ Agregar recomendación</button>
  <label class="l">Firmas (opcional)</label>
  <div class="row" style="display:flex;gap:8px">
   <div style="flex:1">${d.sigTec ? `<img class="sigimg" src="${d.sigTec}">` : ''}<button class="btn sec sm" data-a="sig" data-w="sigTec">✍️ Técnico</button></div>
   <div style="flex:1">${d.sigCli ? `<img class="sigimg" src="${d.sigCli}">` : ''}<button class="btn sec sm" data-a="sig" data-w="sigCli">✍️ Cliente</button></div></div>
  <button class="btn" data-a="finish">${u.role === 'tec' ? 'Enviar a revisión' : 'Finalizar y generar PDF'}</button>
  <button class="btn sec" data-a="cancel">Descartar</button>`;
}

function vPdf() {
  const r = S.reports.find(x => x.id === cur); if (!r) return '';
  const ready = pdfBlob[r.id + r.upd], u = me(), ok = r.status === 'aprobado';
  return `<div class="big">${ok ? '✅' : '🕒'}</div><h3 style="text-align:center">${ok ? 'Informe aprobado' : 'Informe ' + STAT[r.status][0].toLowerCase()}</h3>
  <div class="card" style="text-align:center"><b>${esc(r.num)}</b><br>${esc(r.cliente)} · ${esc(r.instalacion)}<div class="muted">${r.photos.length} fotos</div></div>
  ${ok ? '' : '<div class="note">Este PDF es un <b>borrador</b> (marca de agua). Solo el informe aprobado se entrega al cliente.</div>'}
  ${ready ? `${ok ? `<button class="btn wa" data-a="share" data-id="${r.id}">Compartir por WhatsApp</button>` : ''}
  <button class="btn sec" data-a="dl" data-id="${r.id}">Descargar / abrir PDF</button>` : '<p class="muted" style="text-align:center">Generando PDF…</p>'}
  ${u.role === 'tec' && r.status === 'revision' ? '<button class="btn wa" data-a="notify" data-id="' + r.id + '">Avisar al supervisor por WhatsApp</button>' : ''}
  ${isStaff(u) && r.status === 'revision' ? `<button class="btn" data-a="approve" data-id="${r.id}">✅ Aprobar</button><button class="btn sec" data-a="reject" data-id="${r.id}">↩ Devolver al técnico</button>` : ''}
  <button class="btn sec" data-a="go" data-v="${u.role === 'tec' ? 'home' : u.role === 'cli' ? 'crep' : isStaff(u) ? 'fold' : 'rep'}"${isStaff(u) ? ` data-c="${esc(ckey(r.cliente))}"` : ''}>Volver</button>`;
}

function vRep() {
  const u = me(), l = S.reports;
  return `<h3>${isStaff(u) ? 'Todos los informes' : u.role === 'cli' ? 'Mis informes' : 'Mis informes'}</h3>` + (l.map(repItem).join('') || '<p class="muted">No hay informes todavía.</p>');
}

const ckey = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
function folders() {
  const m = new Map();
  const add = (name, k) => { const key = ckey(name); if (!key) return null; if (!m.has(key)) m.set(key, { key, name: name.trim(), reps: [], novs: [] }); return m.get(key)[k]; };
  S.reports.forEach(r => add(r.cliente, 'reps')?.push(r));
  S.novs.forEach(n => add(n.cn, 'novs')?.push(n));
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
}
function vFold() {
  const all = folders(), f = cur && all.find(x => x.key === cur);
  if (f) {
    const pend = f.reps.filter(r => r.status === 'revision').length;
    return `<button class="btn sm sec" data-a="go" data-v="fold">← Todas las carpetas</button><h3>📁 ${esc(f.name)}</h3>
    <div class="muted">${f.reps.length} informes${pend ? ' · ' + pend + ' en revisión' : ''} · ${f.novs.length} novedades</div>
    <h3>Informes</h3>${f.reps.map(repItem).join('') || '<p class="muted">Sin informes.</p>'}
    <h3>Novedades</h3>${f.novs.map(n => `<div class="card"><div class="row"><b>#${n.num} ${esc(n.eq)}</b><span class="sp"></span><span class="tag ${n.estado === 'resuelta' ? 'g' : n.estado === 'asignada' ? 'b' : 'r'}">${n.estado}</span></div><div class="muted">${esc(n.d)}</div><div class="muted">${fmt(n.dt)}</div></div>`).join('') || '<p class="muted">Sin novedades.</p>'}`;
  }
  return `<h3>Carpetas de clientes</h3><input id="f_q" placeholder="Buscar cliente…" oninput="document.querySelectorAll('.fold').forEach(e=>e.style.display=e.dataset.n.includes(this.value.toLowerCase())?'':'none')">`
    + (all.map(x => { const pend = x.reps.filter(r => r.status === 'revision').length;
      return `<div class="card fold" data-n="${esc(x.name.toLowerCase())}" data-a="go" data-v="fold" data-c="${esc(x.key)}" style="cursor:pointer"><div class="row"><b>📁 ${esc(x.name)}</b><span class="sp"></span>${pend ? `<span class="tag o">${pend} en revisión</span>` : ''}</div><div class="muted">${x.reps.length} informes · ${x.novs.length} novedades</div></div>`; }).join('')
    || '<p class="muted">Las carpetas se crean solas al guardar el primer informe o novedad de un cliente.</p>');
}

function vPend() {
  const l = S.reports.filter(r => r.status === 'revision');
  return `<h3>Pendientes de aprobación</h3>` + (l.map(r => `<div class="card"><div class="row"><b>${esc(r.num)}</b><span class="sp"></span><span class="tag ${r.estado === 'Conforme' ? 'g' : r.estado === 'Observado' ? 'o' : 'r'}">${esc(r.estado)}</span></div>
  <div>${esc(r.cliente)} · ${esc(r.instalacion)}</div><div class="muted">${fmt(r.fecha)} · Técnico: ${esc(r.tecnico)} · ${r.photos.length} fotos</div>
  <button class="btn sm sec" data-a="pdf" data-id="${r.id}">📄 Revisar PDF</button><button class="btn sm" data-a="approve" data-id="${r.id}">✅ Aprobar</button><button class="btn sm red" data-a="reject" data-id="${r.id}">↩ Devolver</button></div>`).join('') || '<p class="muted">No hay informes por revisar. 🎉</p>');
}

function vUsr() {
  const l = S.users.map(u => {
    const ex = expired(u), on = u.active && !ex;
    return `<div class="card"><div class="row"><div class="sp"><b>${esc(u.name)}</b> · ${ROLE[u.role]}<div class="muted">${u.role === 'admin' ? 'Administrador' : (ex ? 'Acceso vencido' : (u.exp ? 'Vence: ' + fmtD(u.exp) : 'Sin vencimiento'))}</div></div>
    ${u.role !== 'admin' ? `<label class="sw"><input type="checkbox" data-a="toggle" data-id="${u.id}" ${on ? 'checked' : ''}><i></i></label>` : ''}</div>
    ${u.role !== 'admin' ? `<button class="btn sm sec" data-a="renew" data-id="${u.id}">Renovar 90 días</button><button class="btn sm sec" data-a="setpass" data-id="${u.id}">Nueva clave</button><button class="btn sm red" data-a="deluser" data-id="${u.id}">Eliminar</button>` : ''}</div>`;
  }).join('');
  const inv = S.invites.map(i => `<div class="card"><b>${esc(i.name)}</b> · ${ROLE[i.role]}<div class="muted">Invitación pendiente (aún no se registra)</div>
    <button class="btn sm" data-a="reinvite" data-id="${i.code}">📲 Reenviar</button><button class="btn sm red" data-a="delinv" data-id="${i.code}">Cancelar</button></div>`).join('');
  return `<h3>Usuarios y accesos</h3>${l}${inv ? '<h3>Invitaciones</h3>' + inv : ''}
  <div class="card"><b>Nuevo usuario</b>
  <label class="l">Nombre de usuario</label><input id="u_n" placeholder="Ej: carlos.perez" autocapitalize="none">
  <label class="l">Rol</label><select id="u_r"><option value="tec">Técnico</option><option value="cli">Cliente</option><option value="supervisor">Supervisor</option></select>
  <label class="l">WhatsApp (con código de país)</label><input id="u_w" inputmode="tel" placeholder="593...">
  <label class="l">Duración del acceso</label><select id="u_e"><option value="30">30 días</option><option value="90" selected>90 días</option><option value="365">1 año</option><option value="0">Sin vencimiento</option></select>
  <button class="btn" data-a="adduser">Crear e invitar por WhatsApp</button></div>
  <div class="note"><b>Quitar acceso:</b> apaga el interruptor o elimina al usuario; deja de entrar y de ver datos de inmediato. La persona crea su propia contraseña al abrir su invitación.</div>`;
}

function vNov() {
  const techs = S.users.filter(u => u.role === 'tec' && u.active);
  const l = S.novs.map(n => {
    const t = S.users.find(u => u.id === n.to);
    const c = n.estado === 'resuelta' ? 'g' : n.estado === 'asignada' ? 'b' : 'r';
    return `<div class="card"><div class="row"><b>#${n.num} ${esc(n.cn)}</b><span class="sp"></span><span class="tag ${c}">${n.estado}</span></div>
    <div>${esc(n.eq)} · Urgencia ${esc(n.u)}</div><div class="muted">${esc(n.d)}</div><div class="muted">${fmt(n.dt)}${t ? ' · Asignada a ' + esc(t.name) : ''}</div>
    ${n.photos.length ? `<div class="photos">${n.photos.map(p => thumb(p)).join('')}</div>` : ''}
    ${n.estado !== 'resuelta' ? `<label class="l">Asignar a</label><select data-asg="${n.id}"><option value="">— elegir técnico —</option>${techs.map(x => `<option value="${x.id}" ${x.id === n.to ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
    <button class="btn sm" data-a="assign" data-id="${n.id}">Asignar y avisar</button><button class="btn sm sec" data-a="resolve" data-id="${n.id}">Marcar resuelta</button>` : ''}
    <button class="btn sm red" data-a="delnov" data-id="${n.id}">🗑 Eliminar</button></div>`;
  }).join('');
  return `<h3>Novedades</h3>${l || '<p class="muted">Aún no hay novedades.</p>'}`;
}

function vCfg() {
  const b = brand();
  return `<h3>Ajustes</h3><div class="card">
  <label class="l">Tu WhatsApp (recibe las novedades)</label><input id="c_w" inputmode="tel" value="${esc(S.cfg.wa || '')}" placeholder="593...">
  ${B.editable ? `<label class="l">Nombre de la empresa</label><input id="c_co" value="${esc(S.cfg.company || '')}" placeholder="${esc(B.name)}">
  <label class="l">Color principal</label><input id="c_col" type="color" value="${esc(b.color)}" style="height:46px;padding:3px">
  <label class="l">Logo de la empresa (PNG)</label><div class="row"><img src="${logoSrc()}" style="height:44px;background:${esc(b.color)};padding:4px;border-radius:6px"><button class="btn sec sm" data-a="logo">Cambiar logo</button></div>` : ''}
  <button class="btn" data-a="savecfg">Guardar</button></div>
  <div class="card"><b>Compartir la app</b><div class="muted" style="word-break:break-all">${esc(appLink())}</div>
  <button class="btn sm sec" data-a="copylink">Copiar enlace</button></div>`;
}

function vCnew() {
  return `<h3>Reportar novedad</h3><label class="l">Equipo / ubicación</label><input id="n_eq" placeholder="Ej: Breaker sala 2">
  <label class="l">Describe el problema</label><textarea id="n_d" placeholder="¿Qué está pasando?"></textarea>
  <label class="l">Urgencia</label><div class="seg" id="n_u">${[['Baja', 'g'], ['Media', 'o'], ['Alta', 'r']].map(([s, c]) => `<button data-a="urg" data-s="${s}" class="${(window._urg || 'Media') === s ? 'on ' + c : ''}">${s}</button>`).join('')}</div>
  <label class="l">Fotos</label><div class="photos">${(window._nph || []).map((p, i) => `<div class="ph"><img src="${p}"><button class="x" data-a="delnph" data-i="${i}">✕</button></div>`).join('')}<div class="add" data-a="cam"><b>＋</b>📷 Tomar foto</div></div>
  <button class="btn wa" data-a="sendnov">Enviar novedad</button>`;
}
function vCmine() {
  const u = me(); const l = S.novs.filter(n => n.cid === u.id);
  return `<h3>Mis novedades</h3>` + (l.map(n => `<div class="card"><div class="row"><b>#${n.num} ${esc(n.eq)}</b><span class="sp"></span><span class="tag ${n.estado === 'resuelta' ? 'g' : n.estado === 'asignada' ? 'b' : 'r'}">${n.estado}</span></div><div class="muted">${esc(n.d)}</div><div class="muted">${fmt(n.dt)}</div><button class="btn sm red" data-a="delnov" data-id="${n.id}">🗑 Eliminar</button></div>`).join('') || '<p class="muted">No has enviado novedades.</p>');
}

const HOME = { admin: 'nov', supervisor: 'pend', tec: 'home', cli: 'cnew' };
function render() {
  const y = scrollY, u = me(), pre = ['loading', 'err', 'setup', 'login', 'join'];
  if (!u && !pre.includes(view)) view = 'login';
  else if (u && (!view || pre.includes(view))) view = HOME[u.role];
  if (u && !nav().some(n => n[0] === view) && !['pdf'].includes(view)) view = HOME[u.role];
  const col = brand().color; document.documentElement.style.setProperty('--p', col);
  document.title = B.appName || brand().name;
  const map = { loading: vLoading, err: vErr, setup: vSetup, login: vLogin, join: vJoin, home: vHome, new: vNew, pdf: vPdf, rep: vRep, crep: vRep, fold: vFold, pend: vPend, usr: vUsr, nov: vNov, cfg: vCfg, cnew: vCnew, cmine: vCmine };
  const body = (map[view] || vLogin)();
  $('#app').innerHTML = header() + (pre.includes(view) ? body : `<div class="main">${body}</div>`) + navbar();
  scrollTo(0, y); hydrate();
}

/* ---------- PDF ---------- */
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
async function makePDF(r) {
  const { jsPDF } = window.jspdf, d = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = 210, M = 14, b = brand(), col = hex(b.color); let y = 0;
  const ensure = h => { if (y + h > 280) { d.addPage(); y = 16; } };
  d.setFillColor(...col); d.rect(0, 0, W, 28, 'F'); d.setFillColor(245, 163, 0); d.rect(0, 28, W, 1.6, 'F');
  let lx = M;
  try {
    const lg = await urlData(logoSrc()), [iw, ih] = await imgSize(lg), h = 18, w = Math.min(30, h * iw / ih);
    if (b.logo) { d.setFillColor(255, 255, 255); d.roundedRect(M - 1, 4, w + 2, h + 2, 1.5, 1.5, 'F'); }
    d.addImage(lg, 'PNG', M, 5, w, h); lx = M + w + 4;
  } catch (e) {}
  d.setTextColor(255, 255, 255); d.setFont('helvetica', 'bold'); d.setFontSize(13); d.text(b.name, lx, 14);
  d.setFont('helvetica', 'normal'); d.setFontSize(8); d.text(B.tagline || '', lx, 19);
  d.setFont('helvetica', 'bold'); d.setFontSize(11); d.text('INFORME DE MANTENIMIENTO ELÉCTRICO', W - M, 12, { align: 'right' });
  d.setFontSize(10); d.text('N° ' + r.num, W - M, 19, { align: 'right' });
  y = 36;
  const rows = [['Cliente', r.cliente, 'Fecha', fmt(r.fecha)], ['Instalación', r.instalacion, 'Tipo', r.tipo], ['Técnico', r.tecnico, 'Ubicación', r.ubicacion || '-']];
  const cw = [25, 66, 25, 66];
  d.setFontSize(9.5);
  rows.forEach(row => {
    const ls = row.map((t, i) => d.splitTextToSize(String(t), cw[i] - 4)), h = Math.max(7, Math.max(...ls.map(a => a.length)) * 4.4 + 3); let x = M;
    row.forEach((t, i) => {
      if (i % 2 === 0) { d.setFillColor(234, 241, 252); d.rect(x, y, cw[i], h, 'FD'); d.setFont('helvetica', 'bold'); d.setTextColor(...col); }
      else { d.setDrawColor(203, 210, 217); d.rect(x, y, cw[i], h); d.setFont('helvetica', 'normal'); d.setTextColor(31, 41, 51); }
      d.setDrawColor(203, 210, 217); d.rect(x, y, cw[i], h);
      d.text(ls[i], x + 2, y + 5); x += cw[i];
    }); y += h;
  });
  const bar = t => { ensure(14); d.setFillColor(...col); d.rect(M, y, W - 2 * M, 6.5, 'F'); d.setTextColor(255, 255, 255); d.setFont('helvetica', 'bold'); d.setFontSize(10); d.text(t, M + 2, y + 4.6); y += 10; d.setTextColor(31, 41, 51); };
  y += 5; bar('RESUMEN');
  d.setFont('helvetica', 'normal'); d.setFontSize(10);
  d.splitTextToSize(r.resumen || '-', W - 2 * M).forEach(line => { ensure(6); d.text(line, M, y); y += 4.8; });
  y += 3; ensure(10);
  const ec = r.estado === 'Conforme' ? [30, 158, 90] : r.estado === 'Observado' ? [240, 140, 0] : [214, 40, 57];
  d.setFont('helvetica', 'bold'); d.setTextColor(...col); d.text('Estado general:', M, y + 4);
  d.setFillColor(...ec); d.roundedRect(M + 30, y, 30, 6, 3, 3, 'F'); d.setTextColor(255, 255, 255); d.setFontSize(9); d.text(r.estado.toUpperCase(), M + 45, y + 4.2, { align: 'center' });
  d.setTextColor(...col); d.setFontSize(10); d.text('Próxima revisión:', M + 75, y + 4);
  d.setFont('helvetica', 'normal'); d.setTextColor(31, 41, 51); d.text(r.proxima ? fmtD(r.proxima + 'T12:00') : '-', M + 107, y + 4);
  y += 12;
  if (r.photos.length) {
    bar('REGISTRO FOTOGRÁFICO');
    const bw = 87, bh = 60;
    for (let i = 0; i < r.photos.length; i += 2) {
      ensure(bh + 12);
      for (let j = 0; j < 2 && i + j < r.photos.length; j++) {
        const p = r.photos[i + j], x = M + j * (bw + 8); let data = null;
        try { data = await photoData(p.path); } catch (e) {}
        d.setFillColor(238, 241, 245); d.rect(x, y, bw, bh, 'F');
        if (data) { const [iw, ih] = await imgSize(data), k = Math.min(bw / iw, bh / ih), w = iw * k, h = ih * k; d.addImage(data, 'JPEG', x + (bw - w) / 2, y + (bh - h) / 2, w, h); }
        d.setFont('helvetica', 'normal'); d.setFontSize(8.5); d.setTextColor(60, 70, 80);
        d.text(d.splitTextToSize(`Foto ${i + j + 1}${p.cap ? ' – ' + p.cap : ''}`, bw).slice(0, 2), x, y + bh + 4);
      }
      y += bh + 12;
    }
  }
  const recs = r.recs.filter(x => x.t.trim());
  if (recs.length) {
    bar('RECOMENDACIONES');
    recs.forEach((x, i) => {
      const ls = d.splitTextToSize(x.t, W - 2 * M - 42), h = Math.max(8, ls.length * 4.6 + 4); ensure(h + 2);
      d.setDrawColor(203, 210, 217); d.rect(M, y, W - 2 * M, h);
      d.setFillColor(...col); d.circle(M + 5, y + h / 2, 3, 'F'); d.setTextColor(255, 255, 255); d.setFont('helvetica', 'bold'); d.setFontSize(8.5); d.text(String(i + 1), M + 5, y + h / 2 + 1.1, { align: 'center' });
      d.setTextColor(31, 41, 51); d.setFont('helvetica', 'normal'); d.setFontSize(10); d.text(ls, M + 11, y + 5.5);
      const pc = x.p === 'Alta' ? [214, 40, 57] : x.p === 'Media' ? [240, 140, 0] : [30, 158, 90];
      d.setFillColor(...pc); d.roundedRect(W - M - 36, y + h / 2 - 3, 34, 6, 3, 3, 'F'); d.setTextColor(255, 255, 255); d.setFont('helvetica', 'bold'); d.setFontSize(8); d.text('PRIORIDAD ' + x.p.toUpperCase(), W - M - 19, y + h / 2 + 1.2, { align: 'center' });
      y += h + 2;
    });
  }
  ensure(44); y += 8;
  for (const [i, [k, t, n]] of [['sigTec', 'Firma técnico', r.tecnico], ['sigCli', 'Firma cliente', r.cliente]].entries()) {
    const x = M + i * 94; if (r[k]) d.addImage(r[k], 'PNG', x + 12, y, 50, 22);
    d.setDrawColor(40, 40, 40); d.line(x, y + 24, x + 84, y + 24); d.setFont('helvetica', 'bold'); d.setFontSize(9.5); d.setTextColor(31, 41, 51); d.text(t, x + 42, y + 29, { align: 'center' });
    d.setFont('helvetica', 'normal'); d.text(String(n).slice(0, 40), x + 42, y + 33.5, { align: 'center' });
  }
  const code = (r.id.toUpperCase().replace(/[^A-Z0-9]/g, '') + 'XXXXXXXX').slice(0, 8), n = d.getNumberOfPages(), ok = r.status === 'aprobado';
  for (let i = 1; i <= n; i++) {
    d.setPage(i); d.setDrawColor(203, 210, 217); d.line(M, 287, W - M, 287); d.setFont('helvetica', 'normal'); d.setFontSize(8); d.setTextColor(120, 130, 140);
    if (ok && r.approvedName) d.text(`Revisado y aprobado por: ${r.approvedName}`, W / 2, 284, { align: 'center' });
    d.text(`Informe generado con ${b.name} · Código de verificación: ${code.slice(0, 4)}-${code.slice(4)}`, W / 2, 291, { align: 'center' });
    d.text(`Pág. ${i}/${n}`, W - M, 291, { align: 'right' });
    if (!ok) {
      try {
        d.setGState(new d.GState({ opacity: 0.13 })); d.setTextColor(214, 40, 57); d.setFont('helvetica', 'bold');
        d.setFontSize(80); d.text('BORRADOR', W / 2, 160, { align: 'center', angle: 45 });
        d.setFontSize(22); d.text('PENDIENTE DE APROBACIÓN', W / 2 + 14, 175, { align: 'center', angle: 45 });
        d.setGState(new d.GState({ opacity: 1 }));
      } catch (e) {}
    }
  }
  return d.output('blob');
}
const pdfName = r => `${r.num}_${r.cliente.replace(/[^\w]+/g, '_')}.pdf`;
async function openPdf(id) {
  cur = id; view = 'pdf'; render();
  const r = S.reports.find(x => x.id === id), k = id + r.upd;
  if (!pdfBlob[k]) {
    try {
      const [s] = await rest('GET', `reports?id=eq.${id}&select=sig_tec,sig_cli`);
      pdfBlob[k] = await makePDF({ ...r, sigTec: s?.sig_tec || '', sigCli: s?.sig_cli || '' });
    } catch (e) { console.error(e); toast('Error al generar el PDF: ' + errMsg(e)); return; }
  }
  if (view === 'pdf' && cur === id) render();
}
function download(r) { const u = URL.createObjectURL(pdfBlob[r.id + r.upd]), a = document.createElement('a'); a.href = u; a.download = pdfName(r); a.click(); setTimeout(() => URL.revokeObjectURL(u), 8000); }
const repById = id => S.reports.find(x => x.id === id);
const reload = async () => { if (await load()) render(); };

/* ---------- acciones ---------- */
const A = {
  logout() { logout(); },
  async reload() { await reload(); toast('Actualizado'); },
  async retry() { view = 'loading'; render(); boot(); },
  tologin() { history.replaceState(null, '', location.pathname); view = 'login'; render(); },
  go(el) { go(el.dataset.v, el.dataset.c); },
  async mypass() {
    const p = prompt('Nueva contraseña (mínimo 6 caracteres):'); if (!p) return;
    if (p.length < 6) return toast('Mínimo 6 caracteres');
    await api('/auth/v1/user', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: p }) }); toast('Contraseña actualizada');
  },
  async setup() {
    const n = $('#s_n').value.trim(), p = $('#s_p').value, w = $('#s_w').value.trim(), us = slug(n);
    if (!us || p.length < 6) return toast('Ingresa tu usuario y una contraseña de 6 o más caracteres');
    const j = await signUp(us, p, { name: n });
    setTok(tokFrom(j));
    const cfg = { wa: w }; if (B.editable) cfg.company = ($('#s_co').value || '').trim();
    await rest('PATCH', `profiles?id=eq.${tok.uid}`, { phone: w });
    await rest('POST', 'settings?on_conflict=key', { key: 'cfg', value: cfg }, 'resolution=merge-duplicates,return=representation');
    view = ''; if (await load()) render();
  },
  async join() {
    const p = $('#j_p').value, p2 = $('#j_p2').value;
    if (p.length < 6) return toast('Mínimo 6 caracteres'); if (p !== p2) return toast('Las contraseñas no coinciden');
    const j = await signUp(joinInfo.username, p, { name: joinInfo.name, code: joinCode });
    setTok(tokFrom(j)); history.replaceState(null, '', location.pathname); view = ''; if (await load()) render();
  },
  async login() {
    const n = slug($('#l_n').value), p = $('#l_p').value;
    if (!n || !p) return toast('Ingresa usuario y contraseña');
    const r = await api('/auth/v1/token?grant_type=password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: mail(n), password: p }) }, true);
    setTok(tokFrom(await r.json())); view = ''; if (await load()) render();
  },
  cam() { $('#cam').click(); },
  delph(el) { const p = draft.photos.splice(+el.dataset.i, 1)[0]; if (p.path) draft.removed.push(p.path); render(); },
  estado(el) { draft.estado = el.dataset.s; render(); },
  addrec() { draft.recs.push({ t: '', p: 'Media' }); render(); },
  delrec(el) { draft.recs.splice(+el.dataset.i, 1); if (!draft.recs.length) draft.recs.push({ t: '', p: 'Media' }); render(); },
  cancel() { if (confirm('¿Descartar este informe?')) { draft = null; go(HOME[me().role]); } },
  startnov(el) { draft = newDraft(S.novs.find(n => n.id === el.dataset.id)); go('new'); },
  sig(el) { sigTarget = el.dataset.w; openSig(); },
  async edit(el) {
    const r = repById(el.dataset.id), [s] = await rest('GET', `reports?id=eq.${r.id}&select=sig_tec,sig_cli`);
    draft = { id: r.id, edit: true, tecId: r.tecId, tecnico: r.tecnico, cliente: r.cliente, clientId: r.clientId || '', instalacion: r.instalacion, tipo: r.tipo, ubicacion: r.ubicacion, resumen: r.resumen,
      estado: r.estado, proxima: r.proxima, recs: r.recs.length ? r.recs.map(x => ({ ...x })) : [{ t: '', p: 'Media' }], photos: r.photos.map(p => ({ id: p.path, path: p.path, cap: p.cap || '', data: '' })),
      sigTec: s?.sig_tec || '', sigCli: s?.sig_cli || '', novId: r.novId, removed: [] };
    go('new');
  },
  async finish() {
    const d = draft, u = me(), staff = isStaff(u);
    if (!d.cliente.trim() || !d.instalacion.trim()) return toast('Completa cliente e instalación');
    if (!d.photos.length) return toast('Agrega al menos una foto');
    toast('Guardando… no cierres la app');
    const photos = [];
    for (const p of d.photos) {
      if (!p.path) { const path = `r/${d.id}/${p.id}.jpg`; await upload(path, p.data); p.path = path; }
      photos.push({ path: p.path, cap: p.cap || '' });
    }
    const row = { client_id: d.clientId || null, cliente: d.cliente.trim(), instalacion: d.instalacion.trim(), tipo: d.tipo, ubicacion: d.ubicacion.trim(), resumen: d.resumen.trim(), estado: d.estado,
      proxima: d.proxima || null, recs: d.recs.filter(x => x.t.trim()), photos, sig_tec: d.sigTec, sig_cli: d.sigCli, nov_id: d.novId,
      status: staff ? 'aprobado' : 'revision', note: '', approved_name: staff ? u.name : '' };
    if (d.edit) await rest('PATCH', `reports?id=eq.${d.id}`, row);
    else await rest('POST', 'reports', { ...row, id: d.id, tec_id: u.id, tecnico: u.name });
    if (d.removed.length) rmPhotos(d.removed);
    if (staff && d.novId) await rest('PATCH', `novs?id=eq.${d.novId}`, { estado: 'resuelta' });
    draft = null; await load(); openPdf(d.id);
  },
  pdf(el) { openPdf(el.dataset.id); },
  async share(el) {
    const r = repById(el.dataset.id), f = new File([pdfBlob[r.id + r.upd]], pdfName(r), { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: r.num, text: `Informe de mantenimiento ${r.num} – ${brand().name}` }); } catch (e) {} }
    else { download(r); toast('PDF descargado. Adjúntalo en WhatsApp'); }
  },
  dl(el) { download(repById(el.dataset.id)); },
  notify(el) {
    const r = repById(el.dataset.id);
    open(wa(S.cfg.wa, `✅ Informe ${r.num} listo para revisión\nCliente: ${r.cliente}\nTécnico: ${r.tecnico}\n\nÁbrelo en la app: ${appLink()}`), '_blank');
  },
  async approve(el) {
    const r = repById(el.dataset.id);
    await rest('PATCH', `reports?id=eq.${r.id}`, { status: 'aprobado', approved_name: me().name, note: '' });
    if (r.novId) await rest('PATCH', `novs?id=eq.${r.novId}`, { estado: 'resuelta' });
    toast('Informe aprobado'); await load(); if (view === 'pdf') openPdf(r.id); else render();
  },
  async reject(el) {
    const r = repById(el.dataset.id), note = prompt('¿Qué debe corregir el técnico?'); if (note === null) return;
    await rest('PATCH', `reports?id=eq.${r.id}`, { status: 'devuelto', note: note.trim() });
    toast('Devuelto al técnico'); await load(); go('pend');
  },
  async toggle(el) { await rest('PATCH', `profiles?id=eq.${el.dataset.id}`, { active: el.checked }); toast(el.checked ? 'Acceso activado' : 'Acceso retirado'); await reload(); },
  async renew(el) { await rest('PATCH', `profiles?id=eq.${el.dataset.id}`, { active: true, exp: new Date(Date.now() + 90 * 864e5).toISOString() }); toast('Acceso renovado 90 días'); await reload(); },
  async setpass(el) {
    const u = S.users.find(x => x.id === el.dataset.id), p = prompt(`Nueva contraseña para ${u.name} (mínimo 6 caracteres):`); if (!p) return;
    await rpc('admin_set_password', { uid: u.id, pw: p }); toast('Contraseña cambiada. Avísale al usuario.');
  },
  async deluser(el) {
    const u = S.users.find(x => x.id === el.dataset.id);
    if (confirm(`¿Eliminar a ${u.name}? Perderá el acceso de inmediato.`)) { await rpc('admin_delete_user', { uid: u.id }); await reload(); }
  },
  async adduser() {
    const name = $('#u_n').value.trim(), us = slug(name), days = +$('#u_e').value;
    if (!us) return toast('Escribe un nombre de usuario');
    if (S.users.some(u => u.username === us) || S.invites.some(i => i.username === us)) return toast('Ese usuario ya existe o tiene invitación pendiente');
    const code = [...crypto.getRandomValues(new Uint8Array(9))].map(b => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
    const inv = { code, username: us, name, role: $('#u_r').value, phone: $('#u_w').value.trim(), days };
    await rest('POST', 'invites', inv); await reload(); sendInvite(inv);
  },
  reinvite(el) { sendInvite(S.invites.find(i => i.code === el.dataset.id)); },
  async delinv(el) { await rest('DELETE', `invites?code=eq.${el.dataset.id}`); await reload(); },
  async assign(el) {
    const n = S.novs.find(x => x.id === el.dataset.id), sel = document.querySelector(`[data-asg="${n.id}"]`).value;
    if (!sel) return toast('Elige un técnico');
    await rest('PATCH', `novs?id=eq.${n.id}`, { assigned_to: sel, estado: 'asignada' }); const t = S.users.find(u => u.id === sel);
    await load(); render();
    open(wa(t.phone, `🔔 Nueva orden #${n.num}\nCliente: ${n.cn}\nEquipo: ${n.eq}\nUrgencia: ${n.u}\n"${n.d}"\n\nAbre la app: ${appLink()}`), '_blank');
  },
  async resolve(el) { await rest('PATCH', `novs?id=eq.${el.dataset.id}`, { estado: 'resuelta' }); await reload(); },
  async delnov(el) {
    const n = S.novs.find(x => x.id === el.dataset.id);
    if (n && confirm(`¿Eliminar la novedad #${n.num}?`)) { await rest('DELETE', `novs?id=eq.${n.id}`); rmPhotos(n.photos.map(p => p.path)); await reload(); }
  },
  async delrep(el) {
    const r = repById(el.dataset.id);
    if (r && confirm(`¿Eliminar el informe ${r.num}? Esta acción no se puede deshacer.`)) { await rest('DELETE', `reports?id=eq.${r.id}`); rmPhotos(r.photos.map(p => p.path)); await reload(); }
  },
  urg(el) { window._urg = el.dataset.s; render(); },
  delnph(el) { window._nph.splice(+el.dataset.i, 1); render(); },
  async sendnov() {
    const eq = $('#n_eq').value.trim(), d = $('#n_d').value.trim(), u = me();
    if (!eq || !d) return toast('Completa equipo y descripción');
    toast('Enviando… no cierres la app');
    const ph = window._nph || [], id = uuid(), photos = [];
    for (let i = 0; i < ph.length; i++) { const path = `n/${id}/${i}.jpg`; await upload(path, ph[i]); photos.push({ path }); }
    const [n] = await rest('POST', 'novs', { id, client_id: u.id, cn: u.name, eq, d, urg: window._urg || 'Media', photos });
    const txt = `🔔 Nueva novedad #${n.num}\nCliente: ${u.name}\nEquipo: ${eq}\nUrgencia: ${n.urg}\n"${d}"\n📷 ${ph.length} foto(s)\n\nVer en la app: ${appLink()}`;
    window._nph = []; window._urg = 'Media'; toast('Novedad registrada'); await load();
    const files = await Promise.all(ph.map(async (p, i) => new File([await (await fetch(p)).blob()], `foto${i + 1}.jpg`, { type: 'image/jpeg' })));
    if (files.length && navigator.canShare && navigator.canShare({ files })) { try { await navigator.share({ files, text: txt }); render(); return; } catch (e) {} }
    open(wa(S.cfg.wa, txt), '_blank'); render();
  },
  async savecfg() {
    const cfg = { ...S.cfg, wa: $('#c_w').value.trim() };
    if (B.editable) { cfg.company = $('#c_co').value.trim(); cfg.color = $('#c_col').value; }
    await rest('POST', 'settings?on_conflict=key', { key: 'cfg', value: cfg }, 'resolution=merge-duplicates,return=representation'); S.cfg = cfg; toast('Guardado'); render();
  },
  logo() { $('#logoFile').click(); },
  copylink() { navigator.clipboard?.writeText(appLink()); toast('Enlace copiado'); }
};
function sendInvite(i) {
  const txt = `Hola ${i.name}, te di acceso a ${brand().name}.\n1) Abre este enlace: ${appLink()}#inv=${i.code}\n2) Crea tu contraseña. Tu usuario será: ${i.username}\n(El enlace es personal y vale 30 días)`;
  open(wa(i.phone, txt), '_blank');
}
async function signUp(us, p, data) {
  const r = await api('/auth/v1/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: mail(us), password: p, data }) }, true);
  const j = await r.json();
  if (!j.access_token) throw new Error('En Supabase desactiva "Confirm email" (Authentication > Sign In / Providers > Email)');
  return j;
}

/* ---------- eventos ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-a]'); if (!el || el.type === 'checkbox') return;
  const f = A[el.dataset.a]; if (!f) return;
  if (el.tagName === 'BUTTON') { if (el.disabled) return; el.disabled = true; setTimeout(() => el.disabled = false, 600); }
  Promise.resolve().then(() => f(el)).catch(async err => {
    toast(errMsg(err));
    if (me() && /permiso|JWT|expired|401/i.test(errMsg(err) + err.status)) load().then(ok => ok && render()).catch(() => {});
  });
});
document.addEventListener('change', e => { const el = e.target; if (el.dataset?.a === 'toggle') A.toggle(el).catch(x => toast(errMsg(x))); });
document.addEventListener('input', e => {
  const el = e.target; if (!draft || view !== 'new') return;
  if (el.dataset.f && el.tagName !== 'SELECT') draft[el.dataset.f] = el.value;
  else if (el.dataset.pc) draft.photos[+el.dataset.pc].cap = el.value;
  else if (el.dataset.rt) draft.recs[+el.dataset.rt].t = el.value;
});
document.addEventListener('change', e => {
  const el = e.target; if (!draft || view !== 'new') return;
  if (el.dataset.rp) draft.recs[+el.dataset.rp].p = el.value;
  else if (el.dataset.f === 'tipo') draft.tipo = el.value;
  else if (el.dataset.f === 'clientId') { draft.clientId = el.value; const c = S.users.find(u => u.id === el.value); if (c && !draft.cliente.trim()) draft.cliente = c.name; render(); }
});
$('#cam').addEventListener('change', async e => {
  const fs = [...e.target.files]; e.target.value = '';
  for (const f of fs) { const data = await resize(f); if (view === 'new') draft.photos.push({ id: uid(), data, cap: '' }); else (window._nph = window._nph || []).push(data); }
  render();
});
$('#logoFile').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  const cfg = { ...S.cfg, logo: await resize(f, 400, 0.92) };
  try { await rest('POST', 'settings?on_conflict=key', { key: 'cfg', value: cfg }, 'resolution=merge-duplicates,return=representation'); S.cfg = cfg; render(); } catch (x) { toast(errMsg(x)); }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && me() && LISTS.includes(view)) load().then(ok => ok && LISTS.includes(view) && render()).catch(() => {}); });

/* firma */
function openSig() {
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = '<div class="box"><b>Firma</b><canvas class="sig"></canvas><div style="display:flex;gap:8px"><button class="btn sec" id="sg_c">Borrar</button><button class="btn" id="sg_o">Guardar</button></div></div>';
  document.body.appendChild(m);
  const c = m.querySelector('canvas'); c.width = c.offsetWidth * 2; c.height = c.offsetHeight * 2;
  const x = c.getContext('2d'); x.scale(2, 2); x.lineWidth = 2; x.lineCap = 'round'; x.strokeStyle = '#111'; let dr = false, dirty = false;
  const pt = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  c.onpointerdown = e => { dr = true; dirty = true; x.beginPath(); x.moveTo(...pt(e)); c.setPointerCapture(e.pointerId); };
  c.onpointermove = e => { if (dr) { x.lineTo(...pt(e)); x.stroke(); } };
  c.onpointerup = () => dr = false;
  m.querySelector('#sg_c').onclick = () => { x.clearRect(0, 0, c.width, c.height); dirty = false; };
  m.querySelector('#sg_o').onclick = () => { if (dirty && draft) draft[sigTarget] = c.toDataURL('image/png'); m.remove(); render(); };
}

/* inicio */
async function boot() {
  try {
    const h = location.hash || '';
    if (tok) {
      if (await load()) { history.replaceState(null, '', location.pathname); view = ''; render(); return; }
      return;
    }
    if (h.startsWith('#inv=')) {
      joinCode = h.slice(5); const r = await rpc('invite_info', { c: joinCode }, true); joinInfo = r && r[0] || null; view = 'join';
    } else view = (await rpc('has_admin', {}, true)) ? 'login' : 'setup';
    render();
  } catch (e) {
    if (tok && !/Sesión|invalid|JWT/i.test(String(e.message)) && !(e.status >= 400 && e.status < 500)) { bootErr = errMsg(e); view = 'err'; render(); }
    else { setTok(null); view = 'login'; render(); toast(errMsg(e)); }
  }
}
render(); boot();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
