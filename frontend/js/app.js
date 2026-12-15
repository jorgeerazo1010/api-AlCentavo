'use strict';
/* AlCentavo — SPA sin dependencias ni build. Habla con la API en /api (nginx la reenvía al backend). */

// ---------- Utilidades ----------
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n, cur = 'USD') => new Intl.NumberFormat('es-SV', { style: 'currency', currency: cur }).format(n || 0);
const today = () => new Date().toLocaleDateString('en-CA');
const FULL_MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const ACCOUNT_TYPES = { cash: 'Efectivo', bank: 'Banco', card: 'Tarjeta', savings: 'Ahorros', other: 'Otro' };
const TYPES = { income: 'Ingreso', expense: 'Gasto' };

const session = {
  token: localStorage.getItem('ac_token'),
  user: JSON.parse(localStorage.getItem('ac_user') || 'null'),
};
const state = { month: today().slice(0, 7), budgetMonth: today().slice(0, 7), page: 0, filters: {} };

function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(toast.id);
  toast.id = setTimeout(() => (t.className = ''), 2600);
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(session.token ? { Authorization: 'Bearer ' + session.token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && session.token) logout();
    const detail = data.details?.length ? data.details.map((d) => `${d.field}: ${d.message}`).join(', ') : '';
    throw new Error(detail || data.error || 'Error de conexión');
  }
  return data;
}

const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null)).toString();
const splitMonth = (ym) => ym.split('-').map(Number); // 'YYYY-MM' -> [year, month]

// ---------- Modal de formularios ----------
function fieldHtml(f) {
  const attrs = `name="${f.name}" ${f.required === false ? '' : 'required'} ${f.step ? `step="${f.step}"` : ''} ${f.min != null ? `min="${f.min}"` : ''} ${f.maxlength ? `maxlength="${f.maxlength}"` : ''}`;
  if (f.options) {
    const opts = f.options.map((o) => `<option value="${esc(o.value)}" ${String(o.value) === String(f.value ?? '') ? 'selected' : ''}>${esc(o.label)}</option>`).join('');
    return `<label>${esc(f.label)}<select ${attrs}>${opts}</select></label>`;
  }
  return `<label>${esc(f.label)}<input type="${f.type || 'text'}" ${attrs} value="${esc(f.value ?? '')}"></label>`;
}

function openForm(title, fields, onSubmit, submitLabel = 'Guardar') {
  const dlg = $('#modal');
  dlg.innerHTML = `<form><h2>${esc(title)}</h2>${fields.map(fieldHtml).join('')}<div class="err" id="ferr"></div>
    <div class="row spread"><button type="button" class="btn ghost" id="fcancel">Cancelar</button><button class="btn">${esc(submitLabel)}</button></div></form>`;
  const form = dlg.querySelector('form');
  $('#fcancel').onclick = () => dlg.close();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector('.btn:not(.ghost)');
    btn.disabled = true;
    try {
      await onSubmit(Object.fromEntries(new FormData(form)));
      dlg.close();
    } catch (err) {
      $('#ferr').textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  };
  dlg.showModal();
  return form;
}

// ---------- Sesión ----------
function setSession(data) {
  session.token = data.token;
  session.user = data.user;
  localStorage.setItem('ac_token', data.token);
  localStorage.setItem('ac_user', JSON.stringify(data.user));
}
function logout() {
  session.token = session.user = null;
  localStorage.removeItem('ac_token');
  localStorage.removeItem('ac_user');
  render();
}

function viewAuth(root, mode = 'login') {
  const reg = mode === 'register';
  root.innerHTML = `<div class="auth"><div class="card">
    <div class="brand">💰 AlCentavo</div><p class="muted">Controla tus finanzas personales.</p>
    <form id="authForm">
      ${reg ? '<label>Nombre<input name="name" required minlength="2" autocomplete="name"></label>' : ''}
      <label>Correo<input name="email" type="email" required autocomplete="email"></label>
      <label>Contraseña<input name="password" type="password" required minlength="${reg ? 8 : 1}" autocomplete="${reg ? 'new-password' : 'current-password'}"></label>
      <div class="err" id="authErr"></div>
      <button class="btn" style="width:100%">${reg ? 'Crear cuenta' : 'Iniciar sesión'}</button>
    </form>
    <p class="muted" style="margin-bottom:0">${reg ? '¿Ya tienes cuenta?' : '¿No tienes cuenta?'}
      <button class="link" id="swap">${reg ? 'Inicia sesión' : 'Regístrate'}</button></p>
  </div></div>`;
  $('#swap').onclick = () => viewAuth(root, reg ? 'login' : 'register');
  $('#authForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const data = await api(reg ? '/auth/register' : '/auth/login', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
      setSession(data);
      location.hash = '#/dashboard';
      render();
    } catch (err) {
      $('#authErr').textContent = err.message;
    }
  };
}

// ---------- Vistas ----------
const bar = (pct) => `<div class="bar ${pct >= 100 ? 'over' : pct >= 80 ? 'warn' : ''}"><i style="width:${Math.min(pct, 100)}%"></i></div>`;
// Selector de mes: ‹ Diciembre 2026 ›  (clic en el nombre = volver al mes actual)
const monthPicker = (key) => {
  const [y, m] = splitMonth(state[key]);
  return `<div class="monthnav"><button class="mn-btn" data-mn="-1" aria-label="Mes anterior">‹</button>
    <button class="mn-label" data-mn="0" title="Ir al mes actual">${FULL_MONTHS[m - 1]} ${y}</button>
    <button class="mn-btn" data-mn="1" aria-label="Mes siguiente">›</button></div>`;
};
function bindMonthPicker(key) {
  document.querySelectorAll('[data-mn]').forEach((b) => {
    b.onclick = () => {
      const step = Number(b.dataset.mn);
      const [y, m] = splitMonth(step === 0 ? today().slice(0, 7) : state[key]);
      const d = new Date(y, m - 1 + step, 1);
      state[key] = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      render();
    };
  });
}

async function viewDashboard(el) {
  const [y, m] = splitMonth(state.month);
  const [sum, monthly, budgets, recent] = await Promise.all([
    api(`/reports/summary?month=${m}&year=${y}`),
    api(`/reports/monthly?year=${y}`),
    api(`/budgets?month=${m}&year=${y}`),
    api('/transactions?limit=6'),
  ]);
  const max = Math.max(1, ...monthly.months.flatMap((x) => [x.income, x.expense]));
  const totalExp = sum.expense || 1;

  el.innerHTML = `
    <div class="row spread" style="margin-bottom:1rem"><h1>Resumen</h1>${monthPicker('month')}</div>
    <div class="grid">
      <div class="card stat"><div class="label">Saldo total</div><div class="value">${fmt(sum.total_balance)}</div></div>
      <div class="card stat"><div class="label">Ingresos del mes</div><div class="value income">${fmt(sum.income)}</div></div>
      <div class="card stat"><div class="label">Gastos del mes</div><div class="value expense">${fmt(sum.expense)}</div></div>
      <div class="card stat"><div class="label">Balance del mes</div><div class="value ${sum.net < 0 ? 'expense' : 'income'}">${fmt(sum.net)}</div></div>
    </div>
    <div class="grid two">
      <div class="card"><h2>Gastos por categoría</h2>
        ${sum.expenses_by_category.length ? sum.expenses_by_category.map((c) => `
          <div class="item"><div class="row spread"><span>${esc(c.category_name)}</span><span>${fmt(c.total)} <span class="muted">· ${Math.round((c.total / totalExp) * 100)}%</span></span></div>${bar((c.total / totalExp) * 100)}</div>`).join('')
          : '<div class="empty">Sin gastos este mes</div>'}
      </div>
      <div class="card"><h2>Presupuestos</h2>
        ${budgets.length ? budgets.map((b) => `
          <div class="item"><div class="row spread"><span>${esc(b.category_name)}</span><span>${fmt(b.spent)} / ${fmt(b.amount_limit)}</span></div>${bar(b.percent)}</div>`).join('')
          : '<div class="empty">No hay presupuestos para este mes. <a href="#/budgets">Crear uno</a></div>'}
      </div>
    </div>
    <div class="card" style="margin-bottom:1rem"><div class="row spread"><h2>Ingresos vs gastos ${y}</h2>
      <span class="muted"><span class="income">■</span> Ingresos &nbsp;<span class="expense">■</span> Gastos</span></div>
      <div class="chart">${monthly.months.map((x) => `<div class="col"><div class="pair">
        <i style="height:${(x.income / max) * 100}%;background:var(--income)" title="Ingresos ${fmt(x.income)}"></i>
        <i style="height:${(x.expense / max) * 100}%;background:var(--expense)" title="Gastos ${fmt(x.expense)}"></i></div><small>${MONTHS[x.month - 1]}</small></div>`).join('')}</div>
    </div>
    <div class="card"><div class="row spread"><h2>Últimos movimientos</h2><a href="#/transactions">Ver todos</a></div>
      ${txTable(recent.data, false)}</div>`;
  bindMonthPicker('month');
}

function txTable(rows, actions = true) {
  if (!rows.length) return '<div class="empty">No hay movimientos</div>';
  return `<div class="table-wrap"><table><thead><tr><th>Fecha</th><th>Descripción</th><th>Categoría</th><th>Cuenta</th><th class="num">Monto</th>${actions ? '<th></th>' : ''}</tr></thead><tbody>
    ${rows.map((t) => `<tr><td>${esc(t.transaction_date)}</td><td>${esc(t.description || '—')}${t.transfer_id ? ' <span class="muted">(transferencia)</span>' : ''}</td>
      <td>${esc(t.category_name || '—')}</td><td>${esc(t.account_name)}</td>
      <td class="num ${t.type}">${t.type === 'expense' ? '−' : '+'}${fmt(t.amount)}</td>
      ${actions ? `<td class="num">${t.transfer_id ? '' : `<button class="btn ghost sm" data-a="edit" data-id="${t.id}">Editar</button> `}<button class="btn ghost sm" data-a="del" data-id="${t.id}">Borrar</button></td>` : ''}</tr>`).join('')}
    </tbody></table></div>`;
}

const LIMIT = 20;
async function viewTransactions(el) {
  const [accounts, categories] = await Promise.all([api('/accounts'), api('/categories')]);
  const f = state.filters;
  let rows = [];
  const load = async () => {
    const res = await api('/transactions?' + qs({ ...f, limit: LIMIT, offset: state.page * LIMIT }));
    rows = res.data;
    const pages = Math.max(1, Math.ceil(res.total / LIMIT));
    $('#txList').innerHTML = txTable(res.data) +
      `<div class="row spread" style="margin-top:.8rem"><span class="muted">${res.total} movimientos</span>
       <span class="row"><button class="btn ghost sm" data-a="prev" ${state.page === 0 ? 'disabled' : ''}>←</button>
       <span>${state.page + 1} / ${pages}</span><button class="btn ghost sm" data-a="next" ${state.page + 1 >= pages ? 'disabled' : ''}>→</button></span></div>`;
  };
  const opt = (arr, label) => `<option value="">${label}</option>` + arr.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('');

  el.innerHTML = `<div class="row spread" style="margin-bottom:1rem"><h1>Movimientos</h1>
      <span class="row"><button class="btn ghost" data-a="transfer">Transferencia</button><button class="btn" data-a="new">+ Nuevo</button></span></div>
    <div class="filters card">
      <input type="date" id="fFrom" title="Desde" value="${f.from || ''}"><input type="date" id="fTo" title="Hasta" value="${f.to || ''}">
      <select id="fAcc">${opt(accounts, 'Todas las cuentas')}</select>
      <select id="fType"><option value="">Ingresos y gastos</option><option value="income">Ingresos</option><option value="expense">Gastos</option></select>
      <select id="fCat">${opt(categories, 'Todas las categorías')}</select>
      <input type="search" id="fSearch" placeholder="Buscar…" value="${esc(f.search || '')}">
    </div><div class="card" id="txList"></div>`;
  $('#fAcc').value = f.account_id || ''; $('#fType').value = f.type || ''; $('#fCat').value = f.category_id || '';

  const bind = (id, key) => ($(id).onchange = (e) => { f[key] = e.target.value; state.page = 0; load(); });
  bind('#fFrom', 'from'); bind('#fTo', 'to'); bind('#fAcc', 'account_id'); bind('#fType', 'type'); bind('#fCat', 'category_id');
  let t; $('#fSearch').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { f.search = e.target.value; state.page = 0; load(); }, 300); };

  const txForm = (tx) => {
    const type0 = tx?.type || 'expense';
    const catOpts = (type) => [{ value: '', label: 'Sin categoría' }, ...categories.filter((c) => c.type === type).map((c) => ({ value: c.id, label: c.name }))];
    const form = openForm(tx ? 'Editar movimiento' : 'Nuevo movimiento', [
      { name: 'type', label: 'Tipo', options: Object.entries(TYPES).map(([value, label]) => ({ value, label })), value: type0 },
      { name: 'account_id', label: 'Cuenta', options: accounts.map((a) => ({ value: a.id, label: a.name })), value: tx?.account_id },
      { name: 'category_id', label: 'Categoría', options: catOpts(type0), value: tx?.category_id ?? '', required: false },
      { name: 'amount', label: 'Monto', type: 'number', step: '0.01', min: '0.01', value: tx?.amount },
      { name: 'transaction_date', label: 'Fecha', type: 'date', value: tx?.transaction_date || today() },
      { name: 'description', label: 'Descripción', required: false, maxlength: 255, value: tx?.description },
    ], async (v) => {
      const body = { ...v, account_id: +v.account_id, amount: +v.amount, category_id: v.category_id ? +v.category_id : null, description: v.description || null };
      await api(tx ? `/transactions/${tx.id}` : '/transactions', { method: tx ? 'PUT' : 'POST', body });
      toast('Guardado'); load();
    });
    form.elements.type.onchange = (e) => {
      const sel = form.elements.category_id;
      sel.innerHTML = catOpts(e.target.value).map((o) => `<option value="${o.value}">${esc(o.label)}</option>`).join('');
    };
  };

  el.onclick = async (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const a = b.dataset.a;
    if (a === 'new') return txForm();
    if (a === 'prev' || a === 'next') { state.page += a === 'next' ? 1 : -1; return load(); }
    if (a === 'transfer') {
      return openForm('Transferencia entre cuentas', [
        { name: 'from_account_id', label: 'Desde', options: accounts.map((x) => ({ value: x.id, label: `${x.name} (${fmt(x.balance, x.currency)})` })) },
        { name: 'to_account_id', label: 'Hacia', options: accounts.map((x) => ({ value: x.id, label: x.name })), value: accounts[1]?.id },
        { name: 'amount', label: 'Monto', type: 'number', step: '0.01', min: '0.01' },
        { name: 'transaction_date', label: 'Fecha', type: 'date', value: today() },
        { name: 'description', label: 'Descripción', required: false, maxlength: 255 },
      ], async (v) => {
        await api('/transactions/transfer', { method: 'POST', body: { ...v, from_account_id: +v.from_account_id, to_account_id: +v.to_account_id, amount: +v.amount, description: v.description || null } });
        toast('Transferencia realizada'); load();
      }, 'Transferir');
    }
    const id = b.dataset.id;
    if (a === 'edit') return txForm(rows.find((t) => t.id == id));
    if (a === 'del' && confirm('¿Borrar este movimiento? Si es una transferencia se borran ambos lados.')) {
      try { await api(`/transactions/${id}`, { method: 'DELETE' }); toast('Borrado'); load(); } catch (err) { toast(err.message, true); }
    }
  };
  await load();
}

async function viewAccounts(el) {
  const accounts = await api('/accounts');
  const total = accounts.reduce((s, a) => s + a.balance, 0);
  const form = (a) => openForm(a ? 'Editar cuenta' : 'Nueva cuenta', [
    { name: 'name', label: 'Nombre', maxlength: 100, value: a?.name },
    { name: 'type', label: 'Tipo', options: Object.entries(ACCOUNT_TYPES).map(([value, label]) => ({ value, label })), value: a?.type || 'cash' },
    { name: 'currency', label: 'Moneda (3 letras)', maxlength: 3, value: a?.currency || 'USD' },
    { name: 'initial_balance', label: 'Saldo inicial', type: 'number', step: '0.01', value: a?.initial_balance ?? 0 },
  ], async (v) => {
    await api(a ? `/accounts/${a.id}` : '/accounts', { method: a ? 'PUT' : 'POST', body: { ...v, initial_balance: +v.initial_balance } });
    toast('Guardado'); render();
  });
  el.innerHTML = `<div class="row spread" style="margin-bottom:1rem"><h1>Cuentas</h1><button class="btn" data-a="new">+ Nueva cuenta</button></div>
    <div class="grid">${accounts.map((a) => `<div class="card"><div class="row spread"><strong>${esc(a.name)}</strong><span class="muted">${ACCOUNT_TYPES[a.type]}</span></div>
      <div class="stat"><div class="value ${a.balance < 0 ? 'expense' : ''}">${fmt(a.balance, a.currency)}</div></div>
      <div class="row" style="margin-top:.6rem"><button class="btn ghost sm" data-a="edit" data-id="${a.id}">Editar</button><button class="btn ghost sm" data-a="del" data-id="${a.id}">Borrar</button></div></div>`).join('')}</div>
    <p class="muted">Suma de saldos: ${fmt(total)} (sin convertir monedas)</p>`;
  el.onclick = async (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    if (b.dataset.a === 'new') return form();
    const acc = accounts.find((a) => a.id == b.dataset.id);
    if (b.dataset.a === 'edit') return form(acc);
    if (b.dataset.a === 'del' && confirm(`¿Borrar "${acc.name}" y todos sus movimientos?`)) {
      try { await api(`/accounts/${acc.id}`, { method: 'DELETE' }); toast('Cuenta borrada'); render(); } catch (err) { toast(err.message, true); }
    }
  };
}

async function viewCategories(el) {
  const cats = await api('/categories');
  const add = (type) => openForm(`Nueva categoría de ${TYPES[type].toLowerCase()}`, [{ name: 'name', label: 'Nombre', maxlength: 100 }],
    async (v) => { await api('/categories', { method: 'POST', body: { name: v.name, type } }); toast('Guardado'); render(); });
  const col = (type) => `<div class="card"><div class="row spread"><h2>${type === 'income' ? 'Ingresos' : 'Gastos'}</h2><button class="btn sm" data-a="new" data-type="${type}">+ Añadir</button></div>
    ${cats.filter((c) => c.type === type).map((c) => `<div class="row spread item"><span>${esc(c.name)}</span>
      <span><button class="btn ghost sm" data-a="edit" data-id="${c.id}">Renombrar</button> <button class="btn ghost sm" data-a="del" data-id="${c.id}">Borrar</button></span></div>`).join('') || '<div class="empty">Sin categorías</div>'}</div>`;
  el.innerHTML = `<h1>Categorías</h1><div class="grid two">${col('expense')}${col('income')}</div>`;
  el.onclick = async (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    if (b.dataset.a === 'new') return add(b.dataset.type);
    const cat = cats.find((c) => c.id == b.dataset.id);
    if (b.dataset.a === 'edit') {
      return openForm('Renombrar categoría', [{ name: 'name', label: 'Nombre', maxlength: 100, value: cat.name }],
        async (v) => { await api(`/categories/${cat.id}`, { method: 'PUT', body: v }); toast('Guardado'); render(); });
    }
    if (b.dataset.a === 'del' && confirm(`¿Borrar "${cat.name}"? Los movimientos quedarán sin categoría y se borrarán sus presupuestos.`)) {
      try { await api(`/categories/${cat.id}`, { method: 'DELETE' }); toast('Categoría borrada'); render(); } catch (err) { toast(err.message, true); }
    }
  };
}

async function viewBudgets(el) {
  const [y, m] = splitMonth(state.budgetMonth);
  const [budgets, cats] = await Promise.all([api(`/budgets?month=${m}&year=${y}`), api('/categories?type=expense')]);
  const form = (b) => openForm(b ? 'Editar presupuesto' : 'Nuevo presupuesto', [
    { name: 'category_id', label: 'Categoría de gasto', options: cats.map((c) => ({ value: c.id, label: c.name })), value: b?.category_id },
    { name: 'amount_limit', label: 'Límite mensual', type: 'number', step: '0.01', min: '0.01', value: b?.amount_limit },
  ], async (v) => {
    await api('/budgets', { method: 'POST', body: { category_id: +v.category_id, amount_limit: +v.amount_limit, month: m, year: y } });
    toast('Guardado'); render();
  });
  el.innerHTML = `<div class="row spread" style="margin-bottom:1rem"><h1>Presupuestos</h1><span class="row">${monthPicker('budgetMonth')}<button class="btn" data-a="new">+ Nuevo</button></span></div>
    <div class="card">${budgets.length ? budgets.map((b) => `<div class="item"><div class="row spread"><strong>${esc(b.category_name)}</strong>
      <span><span class="${b.remaining < 0 ? 'expense' : ''}">${fmt(b.spent)}</span> / ${fmt(b.amount_limit)} · ${b.percent}%
      <button class="btn ghost sm" data-a="edit" data-id="${b.id}">Editar</button> <button class="btn ghost sm" data-a="del" data-id="${b.id}">Borrar</button></span></div>
      ${bar(b.percent)}<small class="muted">${b.remaining >= 0 ? `Te quedan ${fmt(b.remaining)}` : `Excedido por ${fmt(-b.remaining)}`}</small></div>`).join('')
      : '<div class="empty">No hay presupuestos para este mes</div>'}</div>`;
  bindMonthPicker('budgetMonth');
  el.onclick = async (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    if (b.dataset.a === 'new') return cats.length ? form() : toast('Primero crea una categoría de gasto', true);
    const bud = budgets.find((x) => x.id == b.dataset.id);
    if (b.dataset.a === 'edit') return form(bud);
    if (b.dataset.a === 'del' && confirm('¿Borrar este presupuesto?')) {
      try { await api(`/budgets/${bud.id}`, { method: 'DELETE' }); toast('Presupuesto borrado'); render(); } catch (err) { toast(err.message, true); }
    }
  };
}

// ---------- Router ----------
const ROUTES = {
  dashboard: ['Resumen', viewDashboard],
  transactions: ['Movimientos', viewTransactions],
  accounts: ['Cuentas', viewAccounts],
  categories: ['Categorías', viewCategories],
  budgets: ['Presupuestos', viewBudgets],
};

async function render() {
  const root = $('#app');
  if (!session.token) return viewAuth(root);
  const name = (location.hash.replace('#/', '') || 'dashboard').split('?')[0];
  const key = ROUTES[name] ? name : 'dashboard';
  root.innerHTML = `<div class="shell"><nav class="side"><div class="brand">💰 AlCentavo</div>
    ${Object.entries(ROUTES).map(([k, [label]]) => `<a href="#/${k}" class="${k === key ? 'active' : ''}">${label}</a>`).join('')}
    <div class="user muted">${esc(session.user?.name)}<br><button class="link" id="logout">Cerrar sesión</button></div></nav><main id="main"><div class="empty">Cargando…</div></main></div>`;
  $('#logout').onclick = logout;
  try {
    await ROUTES[key][1]($('#main'));
  } catch (err) {
    if (session.token) $('#main').innerHTML = `<div class="card empty">No se pudo cargar: ${esc(err.message)}</div>`;
  }
}

window.addEventListener('hashchange', () => { state.page = 0; render(); });
render();