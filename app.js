(() => {
'use strict';
const B = window.BRAND;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const pad = n => String(n).padStart(2, '0');
const fmt = t => { const d = new Date(t); return `${pad(d.getDate())}/${pad(d.getMonth()+1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fmtD = t => { const d = new Date(t); return `${pad(d.getDate())}/${pad(d.getMonth()+1)}/${d.getFullYear()}`; };
const toast = m => { const t = $('#toast'); t.textContent = m; t.className = 'show'; clearTimeout(toast.h); toast.h = setTimeout(() => t.className = '', 2600); };
const ROLE = { admin: 'Administrador', tec: 'Técnico', cli: 'Cliente' };
const TIPOS = ['Mantenimiento preventivo', 'Mantenimiento correctivo', 'Inspección / termografía', 'Instalación'];
const PRIO = ['Baja', 'Media', 'Alta'];

/* ---------- almacenamiento (IndexedDB) ---------- */
const DB = {
  db: null,
  open() { return new Promise((ok, no) => { const r = indexedDB.open('app-' + B.id, 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => { this.db = r.result; ok(); }; r.onerror = () => no(r.error); }); },
  get(k) { return new Promise(ok => { const r = this.db.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => ok(r.result); r.onerror = () => ok(undefined); }); },
  set(k, v) { return new Promise(ok => { const t = this.db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => ok(); t.onerror = () => ok(); }); },
  del(k) { return new Promise(ok => { const t = this.db.transaction('kv', 'readwrite'); t.objectStore('kv').delete(k); t.oncomplete = () => ok(); }); }
};
let S = { users: [], reports: [], novs: [], cfg: {} };
const save = () => DB.set('S', S);
let ses = localStorage.getItem('ses-' + B.id) || null;
let view = 'login', cur = null, draft = null, pdfBlob = {}, sigTarget = null;

const me = () => S.users.find(u => u.id === ses);
const brand = () => B.editable
  ? { name: S.cfg.company || B.name, color: S.cfg.color || B.color, logo: S.cfg.logo || null }
  : { name: B.name, color: B.color, logo: null };
const logoSrc = () => brand().logo || B.logo;
const expired = u => u.exp && Date.now() > u.exp;
const appLink = () => location.origin + location.pathname;
const enc = o => encodeURIComponent(btoa(unescape(encodeURIComponent(JSON.stringify(o)))));
const dec = s => JSON.parse(decodeURIComponent(escape(atob(decodeURIComponent(s)))));
const wa = (phone, text) => `https://wa.me/${String(phone || '').replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;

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
const urlData = async u => { const b = await (await fetch(u)).blob(); return new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); }); };

/* ---------- navegación ---------- */
const NAV = {
  admin: [['nov', '🔔', 'Novedades'], ['new', '📷', 'Informe'], ['rep', '📄', 'Informes'], ['usr', '👥', 'Usuarios'], ['cfg', '⚙️', 'Ajustes']],
  tec: [['home', '📋', 'Órdenes'], ['new', '📷', 'Informe'], ['rep', '📄', 'Mis PDFs']],
  cli: [['cnew', '➕', 'Reportar'], ['cmine', '📋', 'Mis novedades']]
};
function go(v, c) { view = v; cur = c ?? null; if (v === 'new' && !draft) draft = newDraft(); render(); scrollTo(0, 0); }

function newDraft(nov) {
  const u = me();
  return { id: uid(), cliente: nov?.cn || '', instalacion: nov?.eq || '', tipo: nov ? TIPOS[1] : TIPOS[0], ubicacion: '', resumen: nov?.d || '',
    estado: 'Conforme', proxima: '', recs: [{ t: '', p: 'Media' }], photos: [], sigTec: '', sigCli: '', novId: nov?.id || null, tecId: u?.id };
}

/* ---------- vistas ---------- */
function header() {
  const u = me(), b = brand();
  return `<div class="hdr"><img src="${logoSrc()}" alt=""><div class="ti"><b>${esc(b.name)}</b><small>${u ? esc(u.name) + ' · ' + ROLE[u.role] : (B.tagline || '')}</small></div>${u ? '<button class="out" data-a="logout">Salir</button>' : ''}</div>`;
}
function navbar() {
  const u = me(); if (!u) return '';
  return '<nav>' + NAV[u.role].map(([k, i, t]) => `<button data-a="go" data-v="${k}" class="${view === k ? 'on' : ''}"><span>${i}</span>${t}</button>`).join('') + '</nav>';
}

function vSetup() {
  const inv = B.editable;
  return `<div class="login"><img src="${logoSrc()}" alt=""><h2>Configuración inicial</h2><p class="muted">Crea la cuenta del administrador de este equipo.</p>
  ${inv ? '<label class="l">Nombre de tu empresa</label><input id="s_co" placeholder="Mi Empresa S.A.">' : ''}
  <label class="l">Tu nombre</label><input id="s_n" placeholder="Nombre y apellido">
  <label class="l">PIN (4 a 8 dígitos)</label><input id="s_p" type="password" inputmode="numeric" maxlength="8">
  <label class="l">Tu WhatsApp (con código de país, ej: 593999999999)</label><input id="s_w" inputmode="tel" placeholder="593...">
  <button class="btn" data-a="setup">Crear administrador</button></div>`;
}
function vLogin() {
  return `<div class="login"><img src="${logoSrc()}" alt=""><h2>${esc(brand().name)}</h2><p class="muted">${esc(B.tagline || 'Informes de mantenimiento eléctrico')}</p>
  <label class="l" style="text-align:left">Usuario</label><input id="l_n" autocomplete="username" placeholder="Tu nombre de usuario">
  <label class="l" style="text-align:left">PIN</label><input id="l_p" type="password" inputmode="numeric" maxlength="8">
  <button class="btn" data-a="login">Ingresar</button>
  <p class="muted" style="margin-top:14px">El acceso lo autoriza el administrador.</p></div>`;
}

function repItem(r) {
  const c = r.estado === 'Conforme' ? 'g' : r.estado === 'Observado' ? 'o' : 'r';
  return `<div class="card"><div class="row"><b>${esc(r.num)}</b><span class="sp"></span><span class="tag ${c}">${esc(r.estado)}</span></div>
  <div>${esc(r.cliente)} · ${esc(r.instalacion)}</div><div class="muted">${fmt(r.fecha)} · ${esc(r.tecnico)} · ${r.photos.length} fotos</div>
  <button class="btn sm" data-a="pdf" data-id="${r.id}">📄 Ver / compartir PDF</button>${me().role === 'admin' ? `<button class="btn sm red" data-a="delrep" data-id="${r.id}">🗑 Eliminar</button>` : ''}</div>`;
}

function vHome() {
  const u = me();
  const ord = S.novs.filter(n => n.to === u.id && n.estado !== 'resuelta');
  const mine = S.reports.filter(r => r.tecId === u.id).sort((a, b) => b.fecha - a.fecha).slice(0, 5);
  return `<h3>Órdenes asignadas</h3>` + (ord.length ? ord.map(n => `<div class="card"><div class="row"><b>${esc(n.cn)}</b><span class="sp"></span><span class="tag ${n.u === 'Alta' ? 'r' : n.u === 'Media' ? 'o' : 'g'}">${esc(n.u)}</span></div>
    <div>${esc(n.eq)}</div><div class="muted">${esc(n.d)}</div><button class="btn sm" data-a="startnov" data-id="${n.id}">📷 Iniciar informe</button></div>`).join('') : '<p class="muted">No tienes órdenes pendientes.</p>')
    + `<button class="btn" data-a="go" data-v="new">+ Nuevo informe</button><h3 style="margin-top:20px">Mis últimos informes</h3>` + (mine.map(repItem).join('') || '<p class="muted">Aún no hay informes.</p>');
}

function vNew() {
  const d = draft;
  return `<h3>Nuevo informe</h3>
  <label class="l">Cliente</label><input data-f="cliente" value="${esc(d.cliente)}" placeholder="Nombre del cliente">
  <label class="l">Instalación / equipo</label><input data-f="instalacion" value="${esc(d.instalacion)}" placeholder="Ej: Planta Norte – Tablero principal">
  <label class="l">Tipo de trabajo</label><select data-f="tipo">${TIPOS.map(t => `<option ${t === d.tipo ? 'selected' : ''}>${t}</option>`).join('')}</select>
  <label class="l">Ubicación</label><input data-f="ubicacion" value="${esc(d.ubicacion)}" placeholder="Dirección o sector">
  <label class="l">Fotos (solo cámara)</label>
  <div class="photos">${d.photos.map((p, i) => `<div class="ph"><img src="${p.data}"><button class="x" data-a="delph" data-i="${i}">✕</button><input data-pc="${i}" value="${esc(p.cap)}" placeholder="Descripción de la foto"></div>`).join('')}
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
  <button class="btn" data-a="finish">Finalizar y generar PDF</button>
  <button class="btn sec" data-a="cancel">Descartar borrador</button>`;
}

function vPdf() {
  const r = S.reports.find(x => x.id === cur); if (!r) return '';
  const ready = pdfBlob[r.id];
  return `<div class="big">✅</div><h3 style="text-align:center">Informe listo</h3>
  <div class="card" style="text-align:center"><b>${esc(r.num)}</b><br>${esc(r.cliente)} · ${esc(r.instalacion)}<div class="muted">${r.photos.length} fotos</div></div>
  ${ready ? `<button class="btn wa" data-a="share" data-id="${r.id}">Compartir por WhatsApp</button>
  <button class="btn sec" data-a="dl" data-id="${r.id}">Descargar / abrir PDF</button>` : '<p class="muted" style="text-align:center">Generando PDF…</p>'}
  <button class="btn sec" data-a="go" data-v="${me().role === 'tec' ? 'home' : 'rep'}">Volver</button>`;
}

function vRep() {
  const u = me();
  const l = S.reports.filter(r => u.role === 'admin' || r.tecId === u.id).sort((a, b) => b.fecha - a.fecha);
  return `<h3>${u.role === 'admin' ? 'Todos los informes' : 'Mis PDFs'}</h3>` + (l.map(repItem).join('') || '<p class="muted">No hay informes todavía.</p>');
}

function vUsr() {
  const l = S.users.map(u => {
    const ex = expired(u), on = u.active && !ex;
    return `<div class="card"><div class="row"><div class="sp"><b>${esc(u.name)}</b> · ${ROLE[u.role]}<div class="muted">${u.role === 'admin' ? 'Administrador' : (ex ? 'Acceso vencido' : (u.exp ? 'Vence: ' + fmtD(u.exp) : 'Sin vencimiento'))}</div></div>
    ${u.role !== 'admin' ? `<label class="sw"><input type="checkbox" data-a="toggle" data-id="${u.id}" ${on ? 'checked' : ''}><i></i></label>` : ''}</div>
    ${u.role !== 'admin' ? `<button class="btn sm" data-a="invite" data-id="${u.id}">📲 Enviar acceso</button><button class="btn sm red" data-a="deluser" data-id="${u.id}">Eliminar</button>` : ''}</div>`;
  }).join('');
  return `<h3>Usuarios y accesos</h3>${l}
  <div class="card"><b>Nuevo usuario</b>
  <label class="l">Nombre de usuario</label><input id="u_n" placeholder="Ej: carlos.perez">
  <label class="l">Rol</label><select id="u_r"><option value="tec">Técnico</option><option value="cli">Cliente</option></select>
  <label class="l">PIN (4 a 8 dígitos)</label><input id="u_p" inputmode="numeric" maxlength="8">
  <label class="l">WhatsApp (con código de país)</label><input id="u_w" inputmode="tel" placeholder="593...">
  <label class="l">Duración del acceso</label><select id="u_e"><option value="30">30 días</option><option value="90" selected>90 días</option><option value="365">1 año</option><option value="0">Sin vencimiento</option></select>
  <button class="btn" data-a="adduser">Crear usuario</button></div>
  <div class="note"><b>Quitar acceso:</b> apaga el interruptor o elimina al usuario. Con los datos guardados en cada celular, el acceso también vence en la fecha indicada; para renovarlo envía un nuevo acceso.</div>`;
}

function vNov() {
  const techs = S.users.filter(u => u.role === 'tec' && u.active);
  const l = [...S.novs].sort((a, b) => b.dt - a.dt).map(n => {
    const t = S.users.find(u => u.id === n.to);
    const c = n.estado === 'resuelta' ? 'g' : n.estado === 'asignada' ? 'b' : 'r';
    return `<div class="card"><div class="row"><b>#${n.num} ${esc(n.cn)}</b><span class="sp"></span><span class="tag ${c}">${n.estado}</span></div>
    <div>${esc(n.eq)} · Urgencia ${esc(n.u)}</div><div class="muted">${esc(n.d)}</div><div class="muted">${fmt(n.dt)}${t ? ' · Asignada a ' + esc(t.name) : ''}</div>
    ${n.estado !== 'resuelta' ? `<label class="l">Asignar a</label><select data-asg="${n.id}"><option value="">— elegir técnico —</option>${techs.map(x => `<option value="${x.id}" ${x.id === n.to ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
    <button class="btn sm" data-a="assign" data-id="${n.id}">Asignar y avisar</button><button class="btn sm sec" data-a="resolve" data-id="${n.id}">Marcar resuelta</button>` : ''}
    <button class="btn sm red" data-a="delnov" data-id="${n.id}">🗑 Eliminar</button></div>`;
  }).join('');
  return `<h3>Novedades</h3>${l || '<p class="muted">Aún no hay novedades.</p>'}
  <button class="btn sec" data-a="addnov">＋ Registrar novedad manualmente</button>`;
}

function vCfg() {
  const b = brand();
  return `<h3>Ajustes</h3><div class="card">
  <label class="l">Tu WhatsApp (recibe las novedades)</label><input id="c_w" inputmode="tel" value="${esc(S.cfg.wa || '')}" placeholder="593...">
  ${B.editable ? `<label class="l">Nombre de la empresa</label><input id="c_co" value="${esc(S.cfg.company || '')}" placeholder="${esc(B.name)}">
  <label class="l">Color principal</label><input id="c_col" type="color" value="${esc(b.color)}" style="height:46px;padding:3px">
  <label class="l">Logo de la empresa (PNG)</label><div class="row"><img src="${logoSrc()}" style="height:44px;background:${esc(b.color)};padding:4px;border-radius:6px"><button class="btn sec sm" data-a="logo">Cambiar logo</button></div>` : ''}
  <button class="btn" data-a="savecfg">Guardar</button></div>
  <div class="card"><b>Copia de seguridad</b><div class="muted">Guarda o restaura todos los datos de este equipo.</div>
  <button class="btn sm sec" data-a="export">⬇️ Exportar</button><button class="btn sm sec" data-a="import">⬆️ Importar</button></div>
  <div class="card"><b>Compartir la app</b><div class="muted" style="word-break:break-all">${esc(appLink())}</div>
  <button class="btn sm sec" data-a="copylink">Copiar enlace</button></div>`;
}

function vCnew() {
  return `<h3>Reportar novedad</h3><label class="l">Equipo / ubicación</label><input id="n_eq" placeholder="Ej: Breaker sala 2">
  <label class="l">Describe el problema</label><textarea id="n_d" placeholder="¿Qué está pasando?"></textarea>
  <label class="l">Urgencia</label><div class="seg" id="n_u">${[['Baja', 'g'], ['Media', 'o'], ['Alta', 'r']].map(([s, c]) => `<button data-a="urg" data-s="${s}" class="${(window._urg || 'Media') === s ? 'on ' + c : ''}">${s}</button>`).join('')}</div>
  <label class="l">Fotos</label><div class="photos">${(window._nph || []).map((p, i) => `<div class="ph"><img src="${p}"><button class="x" data-a="delnph" data-i="${i}">✕</button></div>`).join('')}<div class="add" data-a="cam"><b>＋</b>📷 Tomar foto</div></div>
  <button class="btn wa" data-a="sendnov">Enviar novedad por WhatsApp</button>`;
}
function vCmine() {
  const u = me(); const l = S.novs.filter(n => n.cid === u.id).sort((a, b) => b.dt - a.dt);
  return `<h3>Mis novedades</h3>` + (l.map(n => `<div class="card"><b>#${n.num} ${esc(n.eq)}</b><div class="muted">${esc(n.d)}</div><div class="muted">${fmt(n.dt)}</div><button class="btn sm red" data-a="delnov" data-id="${n.id}">🗑 Eliminar</button></div>`).join('') || '<p class="muted">No has enviado novedades.</p>');
}

function render() {
  const y = scrollY; const u = me();
  if (!S.users.length && !(location.hash || '').startsWith('#inv=')) view = 'setup';
  else if (!u && view !== 'setup') view = 'login';
  else if (u && (!view || ['login', 'setup'].includes(view))) view = { admin: 'nov', tec: 'home', cli: 'cnew' }[u.role];
  const col = brand().color; document.documentElement.style.setProperty('--p', col);
  document.title = B.appName || brand().name;
  const map = { setup: vSetup, login: vLogin, home: vHome, new: vNew, pdf: vPdf, rep: vRep, usr: vUsr, nov: vNov, cfg: vCfg, cnew: vCnew, cmine: vCmine };
  const body = (map[view] || vLogin)();
  $('#app').innerHTML = header() + (['login', 'setup'].includes(view) ? body : `<div class="main">${body}</div>`) + navbar();
  scrollTo(0, y);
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
        const p = r.photos[i + j], x = M + j * (bw + 8), data = await DB.get('p:' + p.id);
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
  const code = (r.id.toUpperCase().replace(/[^A-Z0-9]/g, '') + 'XXXXXXXX').slice(0, 8), n = d.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    d.setPage(i); d.setDrawColor(203, 210, 217); d.line(M, 287, W - M, 287); d.setFont('helvetica', 'normal'); d.setFontSize(8); d.setTextColor(120, 130, 140);
    d.text(`Informe generado con ${b.name} · Código de verificación: ${code.slice(0, 4)}-${code.slice(4)}`, W / 2, 291, { align: 'center' });
    d.text(`Pág. ${i}/${n}`, W - M, 291, { align: 'right' });
  }
  return d.output('blob');
}
const pdfName = r => `${r.num}_${r.cliente.replace(/[^\w]+/g, '_')}.pdf`;
async function openPdf(id) {
  cur = id; view = 'pdf'; render();
  const r = S.reports.find(x => x.id === id);
  if (!pdfBlob[id]) { try { pdfBlob[id] = await makePDF(r); } catch (e) { console.error(e); toast('Error al generar el PDF'); return; } }
  if (view === 'pdf' && cur === id) render();
}
function download(r) { const u = URL.createObjectURL(pdfBlob[r.id]), a = document.createElement('a'); a.href = u; a.download = pdfName(r); a.click(); setTimeout(() => URL.revokeObjectURL(u), 8000); }

/* ---------- acciones ---------- */
const A = {
  logout() { localStorage.removeItem('ses-' + B.id); ses = null; view = 'login'; render(); },
  go(el) { go(el.dataset.v); },
  async setup() {
    const n = $('#s_n').value.trim(), p = $('#s_p').value.trim(), w = $('#s_w').value.trim();
    if (!n || !/^\d{4,8}$/.test(p)) return toast('Ingresa tu nombre y un PIN de 4 a 8 dígitos');
    if (B.editable) S.cfg.company = ($('#s_co').value || '').trim();
    S.cfg.wa = w; const u = { id: uid(), name: n, role: 'admin', pin: p, active: true, phone: w };
    S.users.push(u); await save(); ses = u.id; localStorage.setItem('ses-' + B.id, ses); view = 'nov'; render();
  },
  login() {
    const n = $('#l_n').value.trim().toLowerCase(), p = $('#l_p').value.trim();
    const u = S.users.find(x => x.name.toLowerCase() === n && x.pin === p);
    if (!u) return toast('Usuario o PIN incorrecto');
    if (!u.active) return toast('Tu acceso fue desactivado por el administrador');
    if (expired(u)) return toast('Tu acceso venció. Pide uno nuevo al administrador');
    ses = u.id; localStorage.setItem('ses-' + B.id, ses); view = ''; render(); runHash();
  },
  cam() { $('#cam').click(); },
  delph(el) { draft.photos.splice(+el.dataset.i, 1); render(); },
  estado(el) { draft.estado = el.dataset.s; render(); },
  addrec() { draft.recs.push({ t: '', p: 'Media' }); render(); },
  delrec(el) { draft.recs.splice(+el.dataset.i, 1); if (!draft.recs.length) draft.recs.push({ t: '', p: 'Media' }); render(); },
  cancel() { if (confirm('¿Descartar este borrador?')) { draft = null; go(me().role === 'tec' ? 'home' : 'nov'); } },
  startnov(el) { draft = newDraft(S.novs.find(n => n.id === el.dataset.id)); go('new'); },
  sig(el) { sigTarget = el.dataset.w; openSig(); },
  async finish() {
    const d = draft;
    if (!d.cliente.trim() || !d.instalacion.trim()) return toast('Completa cliente e instalación');
    if (!d.photos.length) return toast('Agrega al menos una foto');
    const u = me(), y = new Date().getFullYear(), n = S.reports.filter(r => r.num.includes('-' + y + '-')).length + 1;
    const r = { id: d.id, num: `INF-${y}-${String(n).padStart(4, '0')}`, fecha: Date.now(), tecnico: u.name, tecId: u.id, cliente: d.cliente.trim(), instalacion: d.instalacion.trim(),
      tipo: d.tipo, ubicacion: d.ubicacion.trim(), resumen: d.resumen.trim(), estado: d.estado, proxima: d.proxima, recs: d.recs, sigTec: d.sigTec, sigCli: d.sigCli, novId: d.novId,
      photos: d.photos.map(p => ({ id: p.id, cap: p.cap })) };
    for (const p of d.photos) await DB.set('p:' + p.id, p.data);
    if (d.novId) { const nv = S.novs.find(x => x.id === d.novId); if (nv) nv.estado = 'resuelta'; }
    S.reports.push(r); await save(); draft = null; openPdf(r.id);
  },
  pdf(el) { openPdf(el.dataset.id); },
  async share(el) {
    const r = S.reports.find(x => x.id === el.dataset.id), f = new File([pdfBlob[r.id]], pdfName(r), { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: r.num, text: `Informe de mantenimiento ${r.num} – ${brand().name}` }); } catch (e) {} }
    else { download(r); toast('PDF descargado. Adjúntalo en WhatsApp'); }
  },
  dl(el) { download(S.reports.find(x => x.id === el.dataset.id)); },
  async toggle(el) { const u = S.users.find(x => x.id === el.dataset.id); u.active = el.checked; await save(); toast(u.active ? 'Acceso activado' : 'Acceso retirado'); render(); },
  async delnov(el) { const n = S.novs.find(x => x.id === el.dataset.id); if (n && confirm(`¿Eliminar la novedad #${n.num}?`)) { S.novs = S.novs.filter(x => x !== n); await save(); render(); } },
  async delrep(el) {
    const r = S.reports.find(x => x.id === el.dataset.id);
    if (r && confirm(`¿Eliminar el informe ${r.num}? Esta acción no se puede deshacer.`)) {
      for (const p of r.photos) await DB.del('p:' + p.id);
      S.reports = S.reports.filter(x => x !== r); await save(); render();
    }
  },
  async deluser(el) { const u = S.users.find(x => x.id === el.dataset.id); if (confirm(`¿Eliminar a ${u.name}?`)) { S.users = S.users.filter(x => x !== u); await save(); render(); } },
  async adduser() {
    const n = $('#u_n').value.trim(), p = $('#u_p').value.trim(), days = +$('#u_e').value;
    if (!n || !/^\d{4,8}$/.test(p)) return toast('Nombre y PIN (4 a 8 dígitos) son obligatorios');
    if (S.users.some(u => u.name.toLowerCase() === n.toLowerCase())) return toast('Ese usuario ya existe');
    S.users.push({ id: uid(), name: n, role: $('#u_r').value, pin: p, phone: $('#u_w').value.trim(), active: true, exp: days ? Date.now() + days * 864e5 : 0 });
    await save(); toast('Usuario creado'); render();
  },
  invite(el) {
    const u = S.users.find(x => x.id === el.dataset.id);
    if (u.exp && expired(u)) { u.exp = Date.now() + 90 * 864e5; save(); }
    const link = `${appLink()}#inv=${enc({ id: u.id, name: u.name, role: u.role, pin: u.pin, phone: u.phone, exp: u.exp, wa: S.cfg.wa, co: S.cfg.company, col: S.cfg.color })}`;
    const txt = `Hola ${u.name}, te di acceso a ${brand().name}.\n1) Abre este enlace: ${link}\n2) Ingresa con usuario: ${u.name} y PIN: ${u.pin}`;
    open(wa(u.phone, txt), '_blank');
  },
  async assign(el) {
    const n = S.novs.find(x => x.id === el.dataset.id), sel = document.querySelector(`[data-asg="${n.id}"]`).value;
    if (!sel) return toast('Elige un técnico');
    n.to = sel; n.estado = 'asignada'; await save(); const t = S.users.find(u => u.id === sel);
    const link = `${appLink()}#asg=${enc({ ...n, to: sel })}`;
    open(wa(t.phone, `🔔 Nueva orden #${n.num}\nCliente: ${n.cn}\nEquipo: ${n.eq}\nUrgencia: ${n.u}\n"${n.d}"\n\nAbre en la app: ${link}`), '_blank'); render();
  },
  async resolve(el) { S.novs.find(x => x.id === el.dataset.id).estado = 'resuelta'; await save(); render(); },
  async addnov() {
    const cn = prompt('Cliente:'); if (!cn) return; const eq = prompt('Equipo / ubicación:') || ''; const d = prompt('Descripción:') || '';
    S.novs.push({ id: uid(), num: S.novs.length + 1, cn, eq, d, u: 'Media', dt: Date.now(), estado: 'nueva' }); await save(); render();
  },
  urg(el) { window._urg = el.dataset.s; render(); },
  delnph(el) { window._nph.splice(+el.dataset.i, 1); render(); },
  async sendnov() {
    const eq = $('#n_eq').value.trim(), d = $('#n_d').value.trim(), u = me();
    if (!eq || !d) return toast('Completa equipo y descripción');
    const n = { id: uid(), num: Date.now().toString().slice(-5), cid: u.id, cn: u.name, eq, d, u: window._urg || 'Media', dt: Date.now(), estado: 'nueva' };
    S.novs.push(n); await save(); const ph = window._nph || [];
    const link = `${appLink()}#nov=${enc(n)}`, wnum = u.wa || S.cfg.wa;
    const txt = `🔔 Nueva novedad #${n.num}\nCliente: ${n.cn}\nEquipo: ${eq}\nUrgencia: ${n.u}\n"${d}"\n📷 ${ph.length} foto(s)\n\nAbrir en la app: ${link}`;
    window._nph = []; window._urg = 'Media'; toast('Novedad enviada');
    const files = await Promise.all(ph.map(async (p, i) => new File([await (await fetch(p)).blob()], `foto${i + 1}.jpg`, { type: 'image/jpeg' })));
    if (files.length && navigator.canShare && navigator.canShare({ files })) { try { await navigator.share({ files, text: txt }); render(); return; } catch (e) {} }
    open(wa(wnum, txt), '_blank'); render();
  },
  async savecfg() {
    S.cfg.wa = $('#c_w').value.trim();
    if (B.editable) { S.cfg.company = $('#c_co').value.trim(); S.cfg.color = $('#c_col').value; }
    await save(); toast('Guardado'); render();
  },
  logo() { $('#logoFile').click(); },
  copylink() { navigator.clipboard?.writeText(appLink()); toast('Enlace copiado'); },
  async export() {
    const photos = {}; for (const r of S.reports) for (const p of r.photos) photos[p.id] = await DB.get('p:' + p.id);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ S, photos })], { type: 'application/json' })); a.download = `respaldo_${B.id}_${fmtD(Date.now()).replace(/\//g, '-')}.json`; a.click();
  },
  import() { $('#bkFile').click(); }
};

/* ---------- eventos ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-a]'); if (!el || el.type === 'checkbox') return;
  const f = A[el.dataset.a]; if (f) f(el);
});
document.addEventListener('change', e => { const el = e.target; if (el.dataset?.a === 'toggle') A.toggle(el); });
document.addEventListener('input', e => {
  const el = e.target; if (!draft || view !== 'new') return;
  if (el.dataset.f) draft[el.dataset.f] = el.value;
  else if (el.dataset.pc) draft.photos[+el.dataset.pc].cap = el.value;
  else if (el.dataset.rt) draft.recs[+el.dataset.rt].t = el.value;
});
document.addEventListener('change', e => { const el = e.target; if (draft && view === 'new' && el.dataset.rp) draft.recs[+el.dataset.rp].p = el.value; if (draft && view === 'new' && el.dataset.f === 'tipo') draft.tipo = el.value; });
$('#cam').addEventListener('change', async e => {
  const fs = [...e.target.files]; e.target.value = '';
  for (const f of fs) { const data = await resize(f); if (view === 'new') draft.photos.push({ id: uid(), data, cap: '' }); else (window._nph = window._nph || []).push(data); }
  render();
});
$('#logoFile').addEventListener('change', async e => { const f = e.target.files[0]; if (!f) return; S.cfg.logo = await resize(f, 400, 0.92); await save(); render(); });
$('#bkFile').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try { const j = JSON.parse(await f.text()); S = j.S; for (const [k, v] of Object.entries(j.photos || {})) await DB.set('p:' + k, v); await save(); toast('Datos restaurados'); render(); } catch (x) { toast('Archivo inválido'); }
});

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

/* enlaces entrantes (invitaciones, novedades, órdenes) */
async function runHash() {
  const h = location.hash || ''; if (!h.startsWith('#')) return;
  try {
    if (h.startsWith('#inv=')) {
      const o = dec(h.slice(5)), ex = S.users.find(u => u.id === o.id);
      if (ex) Object.assign(ex, { pin: o.pin, exp: o.exp, active: true, name: o.name }); else S.users.push({ id: o.id, name: o.name, role: o.role, pin: o.pin, phone: o.phone, exp: o.exp, active: true, wa: o.wa });
      if (o.wa) S.cfg.wa = S.cfg.wa || o.wa;
      if (B.editable) { if (o.co) S.cfg.company = o.co; if (o.col) S.cfg.color = o.col; }
      await save(); toast('Acceso instalado. Ingresa con tu usuario y PIN');
    } else if (me() && (h.startsWith('#nov=') || h.startsWith('#asg='))) {
      const o = dec(h.slice(5)), ex = S.novs.find(n => n.id === o.id);
      if (ex) Object.assign(ex, o); else S.novs.push(o);
      await save(); toast(h.startsWith('#nov=') ? 'Novedad recibida' : 'Orden recibida');
    } else return;
  } catch (e) { toast('Enlace no válido'); }
  history.replaceState(null, '', location.pathname); render();
}

/* inicio */
(async () => {
  try {
  await DB.open(); S = (await DB.get('S')) || S; S.cfg = S.cfg || {}; S.novs = S.novs || [];
  if (ses && !me()) { ses = null; localStorage.removeItem('ses-' + B.id); }
  if (me() && (!me().active || expired(me()))) { A.logout(); }
  await runHash(); render();
  } catch (e) { $('#app').innerHTML = '<pre style="padding:12px;white-space:pre-wrap">Error: ' + esc(e.stack || e) + '</pre>'; }
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
})();
