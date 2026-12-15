(function (root) {
  'use strict';
  const STORE = 'grs_notificacoes_lidas_v1', STORE_HIDDEN = 'grs_notificacoes_ocultas_v1', LIMIT = 200, DAYS = 7, TTL = DAYS * 86400000;
  const txt = (v) => String(v ?? '');
  function extrair(entregas, agora = Date.now()) {
    const rows = [];
    for (const e of entregas || []) {
      const key = txt(e.firebaseKey || e.id);
      if (!key || !e.historico) continue;
      for (const [id, h] of Object.entries(e.historico)) {
        if (!h || h.origem !== 'portal_motoboy' || !['entregue', 'nao_entregue'].includes(h.tipo) || h.automatico || h.confirmacao_retorno) continue;
        if (typeof h.timestamp !== 'number' || !Number.isFinite(h.timestamp) || h.timestamp < agora - TTL) continue;
        rows.push({ id: key + '/' + id, at: h.timestamp, ok: h.tipo === 'entregue', dav: txt(h.dav ?? e.dav), cliente: txt(h.cliente ?? e.cliente), nome: txt(h.nome) || 'Entregador ' + txt(h.motoboy), motivo: txt(h.motivo_selecionado || h.motivo), obs: txt(h.observacao_motoboy), obsEntrega: txt(h.observacao_entrega), tentativa: h.tentativa || 1 });
      }
    }
    return rows.sort((a, b) => b.at - a.at || b.id.localeCompare(a.id)).slice(0, LIMIT);
  }
  const svgBell = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>';
  const svgStatus = ok => ok ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>' : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
  const svgTrash = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>';
  let rows = [], read = new Map(), hidden = new Map(), known = new Set(), first = true, opened = false, selected = null, ui = null, timer = null, lastToast = null;
  function loadRead() { try { const raw = JSON.parse(localStorage.getItem(STORE) || '[]'); if (Array.isArray(raw)) for (const pair of raw) { if (Array.isArray(pair) && typeof pair[0] === 'string' && Number.isFinite(pair[1]) && pair[1] >= Date.now() - TTL) read.set(pair[0], pair[1]); } } catch { } }
  function saveRead() { try { const min = Date.now() - TTL; for (const [k, v] of read) if (v < min) read.delete(k); localStorage.setItem(STORE, JSON.stringify([...read].sort((a, b) => b[1] - a[1]).slice(0, 1000))); } catch { } }
  function loadHidden() { try { const raw = JSON.parse(localStorage.getItem(STORE_HIDDEN) || '[]'); if (Array.isArray(raw)) for (const pair of raw) { if (Array.isArray(pair) && typeof pair[0] === 'string' && Number.isFinite(pair[1]) && pair[1] >= Date.now() - TTL) hidden.set(pair[0], pair[1]); } } catch { } }
  function saveHidden() { try { const min = Date.now() - TTL; for (const [k, v] of hidden) if (v < min) hidden.delete(k); localStorage.setItem(STORE_HIDDEN, JSON.stringify([...hidden].sort((a, b) => b[1] - a[1]).slice(0, 1000))); } catch { } }
  function elem(tag, cls, content) { const el = document.createElement(tag); if (cls) el.className = cls; if (content !== undefined) el.textContent = content; return el; }
  function time(at) { return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).format(at); }
  function icon(n) { const el = elem('span', 'grs-notif-status ' + (n.ok ? 'is-ok' : 'is-fail')); el.innerHTML = svgStatus(n.ok); return el; }
  function heading(n) { return n.ok ? 'Entrega concluída' : 'Entrega não realizada'; }
  function sub(n) { return n.nome + ' · DAV #' + n.dav + ' · ' + n.cliente; }
  function markRead() { for (const n of rows) read.set(n.id, n.at); saveRead(); }
  function closeToast() { if (!ui) return; clearTimeout(timer); ui.toast.hidden = true; lastToast = null; }
  function updateBadge() { const count = rows.filter(n => !read.has(n.id)).length; ui.badge.hidden = !count; ui.badge.textContent = count > 99 ? '99+' : String(count); ui.bell.setAttribute('aria-label', count ? 'Notificações: ' + count + ' não lidas' : 'Notificações'); }
  function renderList() {
    if (!ui || !opened) return;
    const f = document.createDocumentFragment();
    if (!rows.length) f.append(elem('p', 'grs-notif-empty', 'Nenhuma notificação dos entregadores.'));
    for (const n of rows) {
      const b = elem('button', 'grs-notif-item' + (selected === n.id ? ' is-selected' : ''));
      b.type = 'button';
      b.setAttribute('aria-expanded', String(selected === n.id));
      b.append(icon(n));
      const body = elem('span', 'grs-notif-item-body');
      body.append(elem('strong', '', heading(n)), elem('span', '', sub(n)));
      if (!n.ok) body.append(elem('span', 'grs-notif-reason', n.motivo || 'Motivo não informado'));
      body.append(elem('small', '', time(n.at)));
      b.append(body);
      b.addEventListener('click', () => { selected = selected === n.id ? null : n.id; renderList();[...ui.list.querySelectorAll('.grs-notif-item')].find(x => x.dataset.id === n.id)?.focus({ preventScroll: true }); });
      b.dataset.id = n.id;
      f.append(b);
      if (selected === n.id) {
        const detail = elem('div', 'grs-notif-detail');
        detail.append(elem('strong', '', 'Observação do motoboy'), elem('p', '', n.obs || 'Nenhuma observação complementar.'));
        if (n.obsEntrega) detail.append(elem('strong', '', 'Observação da entrega'), elem('p', '', n.obsEntrega));
        detail.append(elem('small', '', 'Tentativa ' + n.tentativa));
        f.append(detail);
      }
    }
    ui.list.replaceChildren(f);
  }
  function openMenu(id = null) { opened = true; selected = id; markRead(); closeToast(); ui.panel.hidden = false; ui.bell.setAttribute('aria-expanded', 'true'); updateBadge(); renderList(); if (id) { [...ui.list.querySelectorAll('.grs-notif-item')].find(x => x.dataset.id === id)?.scrollIntoView({ block: 'nearest' }); } }
  function closeMenu() { opened = false; selected = null; ui.panel.hidden = true; ui.bell.setAttribute('aria-expanded', 'false'); }
  function clearNotifications() {
    const now = Date.now();
    for (const n of rows) hidden.set(n.id, Math.max(Number(n.at) || 0, now));
    saveHidden();
    rows = [];
    selected = null;
    known = new Set();
    read.clear();
    saveRead();
    closeToast();
    updateBadge();
    renderList();
  }
  function showToast(n, extra) { closeToast(); lastToast = n.id; ui.toastBody.replaceChildren(icon(n)); const body = elem('span', 'grs-notif-toast-body'); body.append(elem('strong', '', heading(n)), elem('span', '', sub(n))); if (!n.ok) body.append(elem('span', 'grs-notif-reason', n.motivo || 'Motivo não informado')); if (extra) body.append(elem('small', '', `+ ${extra} nova(s) no painel`)); ui.toastBody.append(body); ui.toast.hidden = false; timer = setTimeout(closeToast, 8000); }
  function init() {
    if (ui) return true;
    const anchor = document.getElementById('controle-conexao');
    if (!anchor) return false;
    loadRead();
    loadHidden();
    const wrap = elem('div', 'grs-notif-wrap'); wrap.id = 'grs-notif-wrap';
    const bell = elem('button', 'grs-notif-bell'); bell.type = 'button'; bell.innerHTML = svgBell; bell.setAttribute('aria-expanded', 'false'); bell.setAttribute('aria-controls', 'grs-notif-panel'); bell.title = 'Notificações';
    const badge = elem('span', 'grs-notif-count'); badge.hidden = true; bell.append(badge);
    const panel = elem('section', 'grs-notif-panel'); panel.id = 'grs-notif-panel'; panel.hidden = true; panel.setAttribute('aria-label', 'Histórico de notificações');
    const header = elem('div', 'grs-notif-header');
    const title = elem('div'); title.append(elem('strong', '', 'Notificações'), elem('small', '', 'Ações dos entregadores · últimos 7 dias'));
    const clearBtn = elem('button', 'grs-notif-clear'); clearBtn.type = 'button'; clearBtn.innerHTML = svgTrash + '<span>Excluir</span>'; clearBtn.setAttribute('aria-label', 'Excluir notificações'); clearBtn.title = 'Excluir notificações';
    header.append(title, clearBtn);
    const list = elem('div', 'grs-notif-list'); panel.append(header, list);
    const toast = elem('div', 'grs-notif-toast'); toast.hidden = true;
    const toastBody = elem('button', 'grs-notif-toast-body-button'); toastBody.type = 'button';
    const dismiss = elem('button', 'grs-notif-close', '×'); dismiss.type = 'button'; dismiss.setAttribute('aria-label', 'Dispensar alerta');
    toast.append(toastBody, dismiss); toast.setAttribute('role', 'status'); wrap.append(bell, panel, toast);
    const tools = elem('div', 'grs-notif-tools'); anchor.parentNode.insertBefore(tools, anchor); tools.append(wrap, anchor);
    ui = { wrap, bell, badge, panel, list, toast, toastBody, clearBtn };
    bell.addEventListener('click', () => opened ? closeMenu() : openMenu());
    clearBtn.addEventListener('click', () => { clearNotifications(); });
    dismiss.addEventListener('click', closeToast);
    toastBody.addEventListener('click', () => openMenu(lastToast));
    document.addEventListener('click', e => { if (opened && !e.composedPath().includes(wrap)) closeMenu(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && opened) { closeMenu(); bell.focus(); } });
    root.addEventListener('storage', e => { if (e.key === STORE) { read.clear(); loadRead(); updateBadge(); if (opened) renderList(); } if (e.key === STORE_HIDDEN) { hidden.clear(); loadHidden(); if (opened) renderList(); } });
    updateBadge();
    return true;
  }
  function receber(entregas) {
    if (!init()) return;
    const next = extrair(entregas).filter(n => !hidden.has(n.id));
    const arrived = first ? [] : next.filter(n => !known.has(n.id) && !read.has(n.id));
    rows = next;
    known = new Set(next.map(n => n.id));
    first = false;
    if (opened) { markRead(); renderList(); }
    else if (arrived.length) showToast(arrived[0], arrived.length - 1);
    updateBadge();
  }
  root.GRSNotificacoes = { receber, extrair };
})(typeof window !== 'undefined' ? window : globalThis);
