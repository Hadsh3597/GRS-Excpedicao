/* GRS v5 - interface e operação do controle de entregas. Carregar depois de app.js. */
(function (root) {
  'use strict';
  const $ = id => document.getElementById(id);
  const key = e => String(e.firebaseKey || e.id);
  const statusList = ['Pendente', 'Na Rota', 'Entregue', 'Não Entregue'];
  let online = false, recebeu = false, erro = null, salvando = false, selecionando = false, lote = false, geo = 0, geoPendente = false;
  const selecionadas = new Set(); let dialogQueue = Promise.resolve();
  let camposBloqueados = [];
  function conectado() { return online; }
  function conexaoUI() {
    const el = $('controle-conexao'); if (!el) return;
    const ok = online && recebeu && !erro;
    el.className = 'controle-conexao ' + (ok ? 'is-online' : erro ? 'is-error' : 'is-offline');
    el.replaceChildren(document.createElement('i'), document.createTextNode(ok ? ' Conectado' : erro ? ' Falha nos dados' : online ? ' Sincronizando…' : ' Desconectado'));
    atualizarBotao(); if (typeof atualizarAlmocoUI === 'function') atualizarAlmocoUI();
  }
  function leituraOK() { recebeu = true; erro = null; conexaoUI(); }
  function erroLeitura(e) { erro = e || true; conexaoUI(); }
  function baseDia() { const d = $('filtro-data-admin').value; return window.entregasGlobais.filter(e => entregaVisivelNaData(e, d)); }
  // Tempo de espera real da tentativa atual, independente do prazo de entrega.
  const FILTRO_ESPERA = 'Espera30', LIMITE_ESPERA = 30 * 60 * 1000;
  function inicioEspera(e) {
    const reenvio = e.timestamp_reenvio;
    if (typeof reenvio === 'number' && Number.isFinite(reenvio) && reenvio > 0) return reenvio;
    return GRSHistorico.inicioOriginal(e);
  }
  function esperaLonga(e, now = GRSSLA.agora()) {
    if (e.status !== 'Pendente') return false;
    const inicio = inicioEspera(e);
    return Number.isFinite(inicio) && inicio > 0 && now - inicio > LIMITE_ESPERA;
  }
  function correspondeStatus(e, status, now) {
    return !status || (status === 'Retornadas' ? GRSHistorico.retornada(e) : status === FILTRO_ESPERA ? esperaLonga(e, now) : status === 'Almoço' ? GRSAlmoco.pausada(e) : e.status === status);
  }
  function filtrar(lista, { busca = '', motoboy = '', status = '', ordem = 'recentes', now = GRSSLA.agora() } = {}) {
    const q = normalizarTexto(busca).replace(/^#/, '');
    const filtradas = lista.filter(e => (!motoboy || String(e.motoboy) === motoboy) && correspondeStatus(e, status, now) && (!q || [e.dav, e.cliente, e.endereco].some(v => normalizarTexto(v).includes(q))));
    if (status === 'Retornadas') return filtradas.sort((a, b) => GRSHistorico.retornoOrdem(b) - GRSHistorico.retornoOrdem(a));
    if (status === FILTRO_ESPERA) return filtradas.sort((a, b) => inicioEspera(a) - inicioEspera(b) || key(a).localeCompare(key(b)));
    if (!status && ordem === 'recentes') return filtradas.sort(GRSHistorico.ordenarOperacao);
    const prioridade = { Pendente: 0, 'Na Rota': 1, 'Não Entregue': 2, Entregue: 3 };
    return filtradas.sort((a, b) => ordem === 'antigas' ? -GRSHistorico.ordenar(a, b) : ordem === 'situacao' ? ((prioridade[a.status] ?? 9) - (prioridade[b.status] ?? 9) || GRSHistorico.ordenar(a, b)) : GRSHistorico.ordenar(a, b));
  }
  function filtradas(base = baseDia()) { if (erro) return []; return filtrar(base, { busca: $('controle-busca').value, motoboy: $('controle-filtro-motoboy').value, status: $('controle-filtro-status').value, ordem: $('controle-ordem').value }); }
  function mensagemCadastro(msg = '', falha = false) { const el = $('controle-cadastro-status'); el.textContent = msg; el.className = 'controle-form-msg ' + (msg ? (falha ? 'is-error' : 'is-success') : ''); }
  function atualizarBotao() { const b = $('controle-cadastrar'); if (!b) return; b.disabled = salvando || !online || !recebeu || !!erro || geoPendente; b.textContent = salvando ? 'Salvando entrega…' : geoPendente ? 'Identificando endereço…' : 'Cadastrar entrega'; }
  function podeCadastrar() { if (salvando) return false; if (!online || !recebeu || erro) { mensagemCadastro('Aguarde a conexão e a sincronização antes de cadastrar.', true); return false; } if (geoPendente) { mensagemCadastro('Aguarde a identificação do endereço ou selecione o entregador manualmente.', true); return false; } return true; }
  function ocuparCadastro(v) { salvando = v; if (v) { mensagemCadastro(); camposBloqueados = [...$('form-entrega').querySelectorAll('input, select, textarea, button')].filter(el => !el.disabled && el.id !== 'controle-cadastrar'); camposBloqueados.forEach(el => el.disabled = true); } else { camposBloqueados.forEach(el => el.disabled = false); camposBloqueados = []; } atualizarBotao(); }
  function cancelarGeo() { geo++; geoPendente = false; atualizarBotao(); }
  function inicioGeocode() { geoPendente = true; atualizarBotao(); return ++geo; }
  function geocodeValido(t, end) { return t === geo && !salvando && $('endereco').value.trim() === end; }
  function fimGeocode(t) { if (t === geo) { geoPendente = false; atualizarBotao(); } }
  function atualizarOpcoes(base, lista) {
    const sel = $('controle-filtro-motoboy'), v = sel.value; const nomes = Object.entries(nomesMotoboys);
    const opts = '<option value="">Todos os entregadores</option>' + nomes.map(([id, m]) => `<option value="${id}">${escaparHTML(m.nome)}</option>`).join(''); if (sel.innerHTML !== opts) { sel.innerHTML = opts; sel.value = v; }
    const select = $('motoboy');
    const disponivel = recebeu && !erro;
    nomes.forEach(([id, m]) => { const op = [...select.options].find(o => o.value === id); if (op) op.textContent = disponivel ? `${m.nome}${GRSAlmoco.ativa(id) ? " · Em almoço" : ""}` : m.nome; });
    if ($('controle-distribuicao-modal').open) renderizarDistribuicao(lista);
  }
  function renderizarDistribuicao(lista = filtradas()) {
    const disponivel = recebeu && !erro;
    if (!disponivel) { $('controle-distribuicao').textContent = erro ? 'Distribuição indisponível.' : 'Aguardando sincronização…'; return; }
    const counts = Object.entries(nomesMotoboys).map(([id, m]) => { const ds = lista.filter(e => String(e.motoboy) === id); return { id, nome: m.nome, cor: m.cor, p: ds.filter(e => e.status === 'Pendente').length, r: ds.filter(e => e.status === 'Na Rota').length }; });
    const max = Math.max(1, ...counts.map(m => m.p + m.r));
    $('controle-distribuicao').innerHTML = counts.map(m => `<div class="controle-driver"><div class="controle-driver-top"><span><i style="background:${m.cor}"></i>${escaparHTML(m.nome)}${GRSAlmoco.ativa(m.id) ? " · Almoço" : ""}</span><strong>${m.p + m.r}</strong></div><div class="controle-driver-track" aria-label="${m.p} pendentes, ${m.r} em rota"><span class="driver-p" style="width:${m.p / max * 100}%"></span><span class="driver-r" style="width:${m.r / max * 100}%"></span></div><small>${m.p} pendente(s) <span>•</span> ${m.r} em rota</small></div>`).join('');
  }
  function atualizarSelecao(lista = filtradas()) {
    const disponiveis = new Set(lista.filter(e => e.status === 'Pendente').map(key));
    [...selecionadas].forEach(k => { if (!disponiveis.has(k)) selecionadas.delete(k); });
    $('controle-lote').hidden = !selecionando;
    $('controle-selecao').setAttribute('aria-pressed', String(selecionando)); $('controle-selecao').textContent = selecionando ? 'Sair da seleção' : 'Selecionar entregas';
    const todos = $('controle-todos'); todos.checked = disponiveis.size > 0 && selecionadas.size === disponiveis.size; todos.indeterminate = selecionadas.size > 0 && !todos.checked; todos.disabled = lote || !disponiveis.size;
    $('controle-selecionadas').textContent = `${selecionadas.size} selecionada(s)`; $('controle-despachar-lote').disabled = lote || !selecionadas.size || !online || !!erro;
    $('controle-despachar-lote').textContent = lote ? 'Processando…' : 'Despachar selecionadas';
  }
  function criarCard(e, { idJS, motoboy, seletor, acao, voltar, resolver }) {
    const card = document.createElement('article'); const k = key(e), n = GRSHistorico.tentativa(e);
    const classes = { 'Pendente': 'pendente', 'Na Rota': 'rota', 'Entregue': 'entregue', 'Não Entregue': 'falha' };
    card.className = 'card controle-entrega'; card.style.setProperty('--driver-color', motoboy.cor); card.dataset.entregaKey = k;
    const pausa = GRSAlmoco.pausada(e);
    const a = e.status === 'Na Rota' ? '' : acao;
    card.innerHTML = `<div class="controle-card-body"><div class="controle-card-top"><div class="controle-card-ident">${selecionando && e.status === 'Pendente' ? '<input type="checkbox" class="form-check-input controle-check" aria-label="Selecionar entrega">' : ''}<span class="controle-dav">#${escaparHTML(textoSeguro(e.dav))} · ${escaparHTML(textoSeguro(e.hora_reenvio || e.hora_entrada, '—'))}</span>${n > 1 ? `<span class="controle-tentativa">${n}ª tentativa</span>` : ''}</div><span class="controle-status status-${pausa ? 'almoco' : classes[e.status] || 'outro'}" title="${pausa ? 'A entrega pode já ter sido realizada. Aguardando confirmação; situação anterior: ' + escaparHTML(e.status) : ''}">${pausa ? 'Entregador em almoço' : escaparHTML(textoSeguro(e.status))}</span></div><div class="controle-card-main"><div class="controle-cliente"><strong>${escaparHTML(textoSeguro(e.cliente))}</strong><div class="controle-endereco">${escaparHTML(textoSeguro(e.endereco))}<button type="button" class="btn-copiar-entrega" onclick='copiarDadosEntrega(${idJS},this)' title="Copiar cliente, endereço e vendedor" aria-label="Copiar dados">${ICONE_COPIAR}</button></div></div><div class="controle-card-preco"><strong class="controle-card-money">${formatarMoeda(e.valor)}</strong><div class="controle-card-pay">${escaparHTML(textoSeguro(e.pagamento))}</div></div></div>${e.observacoes ? `<div class="controle-card-obs"><b>Obs.</b> ${escaparHTML(e.observacoes)}</div>` : ''}${e.status === 'Não Entregue' ? `<div class="controle-card-obs falha"><b>Motivo:</b> ${escaparHTML(textoSeguro(e.motivo_nao_entrega))}</div>` : ''}<div class="controle-card-footer"><div class="controle-motoboy"><i></i>${seletor}</div><div class="controle-card-actions">${a}<button type="button" class="btn btn-sm btn-outline-secondary controle-detalhes" title="Ver informações e histórico" aria-label="Ver detalhes">Detalhes</button><div class="dropdown"><button class="btn btn-sm btn-outline-secondary controle-mais" type="button" data-bs-toggle="dropdown" aria-label="Mais ações da entrega">⋯</button><div class="dropdown-menu dropdown-menu-end controle-card-menu">${voltar ? `<div>${voltar}</div>` : ''}${resolver ? `<div>${resolver}</div>` : ''}<div><button type="button" onclick='removerEntrega(${idJS})' class="btn btn-sm btn-outline-danger">Excluir entrega</button></div></div></div></div></div></div>`;
    const ck = card.querySelector('.controle-check'); if (ck) { ck.checked = selecionadas.has(k); ck.disabled = lote; card.classList.toggle('is-selected', ck.checked); ck.onchange = () => { if (ck.checked) selecionadas.add(k); else selecionadas.delete(k); card.classList.toggle('is-selected', ck.checked); atualizarSelecao(); }; }
    card.querySelector('.controle-detalhes').onclick = () => abrirDetalhesEntrega(e); GRSSLA.tornarClicavel(card, () => abrirDetalhesEntrega(e)); return card;
  }
  let ultimaListaEspera = null;
  function atualizarContadorEspera(base = baseDia()) {
    const el = document.querySelector('[data-count="Espera30"]'); if (!el) return;
    const quantidade = recebeu && !erro ? filtrar(base, { busca: $('controle-busca').value, motoboy: $('controle-filtro-motoboy').value, status: FILTRO_ESPERA }).length : null;
    el.textContent = quantidade === null ? '—' : quantidade;
    el.closest('[data-controle-status="Espera30"]')?.classList.toggle('is-wait-alert', quantidade > 0);
  }
  function atualizarEsperaPorTempo() {
    if (!$('view-admin') || $('view-admin').classList.contains('d-none') || !recebeu || erro) return;
    atualizarContadorEspera();
    if ($('controle-filtro-status').value !== FILTRO_ESPERA) return;
    const assinatura = JSON.stringify(filtradas().map(key));
    if (assinatura !== ultimaListaEspera) renderizar();
  }
  function renderizar() {
    const c = $('lista-admin'), scroll = c.scrollTop; const base = baseDia(), lista = filtradas(base);
    atualizarOpcoes(base, lista); atualizarSelecao(lista);
    document.querySelectorAll('[data-count]').forEach(el => el.textContent = recebeu && !erro ? (el.dataset.count ? base.filter(e => correspondeStatus(e, el.dataset.count, GRSSLA.agora())).length : base.length) : '—');
    atualizarContadorEspera(base);
    const ret = document.querySelector('[data-count="Retornadas"]'); if (ret) { const n = recebeu && !erro ? filtrar(base, { busca: $('controle-busca').value, motoboy: $('controle-filtro-motoboy').value, status: 'Retornadas' }).length : null; ret.textContent = n === null ? '—' : n; ret.closest('button').classList.toggle('is-wait-alert', n > 0); }
    ultimaListaEspera = $('controle-filtro-status').value === FILTRO_ESPERA ? JSON.stringify(lista.map(key)) : null;
    const filtro = $('controle-filtro-status').value; document.querySelectorAll('[data-controle-status]').forEach(b => { const ativo = b.dataset.controleStatus === filtro; b.classList.toggle('is-active', ativo); b.setAttribute('aria-pressed', String(ativo)); });
    $('controle-ordem').disabled = filtro === FILTRO_ESPERA;
    $('controle-ordem').title = filtro === FILTRO_ESPERA ? 'Neste filtro, as entregas mais antigas aparecem primeiro.' : '';
    $('controle-filtros-indicador').textContent = $('controle-filtro-motoboy').value || filtro === 'Almoço' || $('controle-ordem').value !== 'recentes' ? ' •' : '';
    $('controle-resultados').textContent = erro ? 'Dados indisponíveis' : !carregouEntregas ? 'Carregando…' : `${lista.length} de ${base.length} entregas`;
    if (erro || !carregouEntregas || !lista.length) { c.innerHTML = `<div class="controle-empty"><strong>${erro ? 'Não foi possível carregar as entregas' : !carregouEntregas ? 'Carregando entregas…' : 'Nenhuma entrega encontrada'}</strong><small>${erro ? 'Verifique a conexão e as permissões do Firebase.' : !carregouEntregas ? 'Aguarde a sincronização.' : 'Altere os filtros ou cadastre um novo pedido.'}</small></div>`; return; }
    const nomes = JSON.stringify(nomesMotoboys);
    GRSPerformance.cards(c, lista, key, e => JSON.stringify([e, nomes, GRSAlmoco.pausada(e), selecionando, lote, selecionadas.has(key(e))]), e => criarCardEntrega(e, true, true));
    for (const card of c.querySelectorAll('[data-entrega-key]')) { const ck = card.querySelector('.controle-check'); if (ck) { ck.checked = selecionadas.has(card.dataset.entregaKey); ck.disabled = lote; card.classList.toggle('is-selected', ck.checked); } } c.scrollTop = scroll;
  }
  function perguntar(titulo, msg, tipo = 'confirmar') {
    const abrir = () => new Promise(resolve => {
      const d = document.createElement('dialog'); d.className = 'controle-dialog'; d.setAttribute('aria-labelledby', 'controle-dialog-titulo'); const motivo = tipo === 'motivo', aviso = tipo === 'aviso';
      d.innerHTML = `<form method="dialog"><header><h5 id="controle-dialog-titulo"></h5><button type="submit" value="cancelar" class="btn-close" aria-label="Fechar" formnovalidate></button></header><div class="controle-dialog-body"><p></p>${motivo ? '<label for="controle-motivo" class="form-label">Motivo</label><textarea id="controle-motivo" class="form-control" rows="3" required placeholder="Ex.: cliente ausente"></textarea>' : ''}</div><footer>${aviso ? '' : '<button class="btn btn-outline-secondary" value="cancelar" formnovalidate>Cancelar</button>'}<button class="btn ${tipo === 'excluir' ? 'btn-danger' : 'btn-custom-primary'}" value="confirmar">${aviso ? 'Entendi' : motivo ? 'Registrar motivo' : tipo === 'excluir' ? 'Excluir definitivamente' : 'Confirmar'}</button></footer></form>`;
      d.querySelector('h5').textContent = titulo; d.querySelector('p').textContent = msg; document.body.appendChild(d);
      d.addEventListener('close', () => { const ok = d.returnValue === 'confirmar', v = motivo ? (ok ? d.querySelector('textarea').value.trim() : null) : ok; d.remove(); resolve(v); }, { once: true });
      d.addEventListener('submit', ev => { if (motivo && ev.submitter?.value === 'confirmar' && !d.querySelector('textarea').value.trim()) { ev.preventDefault(); d.querySelector('textarea').focus(); } });
      d.showModal(); if (motivo) d.querySelector('textarea').focus(); else (d.querySelector('footer button[value="cancelar"]') || d.querySelector('footer button'))?.focus();
    }); const tarefa = dialogQueue.then(abrir); dialogQueue = tarefa.catch(() => { }); return tarefa;
  }
  function aviso(t, m) { return perguntar(t, m, 'aviso'); }
  async function executarLote(lista, acao) {
    if (lote || !lista.length) return; if (!online) return aviso('Sem conexão', 'Aguarde a reconexão.');
    lote = true; atualizarSelecao(); let ok = 0;
    try {
      const desp = acao === 'despacho'; if (!await perguntar(desp ? 'Despachar entregas' : 'Concluir entregas em rota', `${desp ? 'Despachar' : 'Marcar como entregues'} ${lista.length} entrega(s)? A ação registra cada alteração no histórico. ${desp ? '' : 'Confira se todas foram realmente entregues.'}`)) return;
      for (const e of lista) { if (!online) break; if (await atualizarEntrega(e.id, acao, {}, e, true)) { ok++; selecionadas.delete(key(e)); } }
      if (ok) exibirToastConfirmacao(`${ok} entrega(s) ${desp ? 'despachada(s)' : 'concluída(s)'}.`);
      if (ok < lista.length) aviso('Operação parcialmente concluída', `${ok} de ${lista.length} entrega(s) atualizadas. As demais podem ter sido alteradas em outro dispositivo ou estar sem conexão. Confira a lista.`);
    } finally { lote = false; if (ok === lista.length) { selecionando = false; selecionadas.clear(); } renderizar(); }
  }
  function iniciar() {
    db.ref('.info/connected').on('value', s => { online = s.val() === true; conexaoUI(); atualizarSelecao(); }, () => { online = false; conexaoUI(); });
    const alterar = () => { GRSPerformance.cancel('controle'); selecionadas.clear(); $('lista-admin').scrollTop = 0; renderizar(); };
    $('controle-busca').addEventListener('input', () => { selecionadas.clear(); atualizarSelecao(); GRSPerformance.debounce('controle', alterar); });
    ['controle-filtro-motoboy', 'controle-filtro-status', 'filtro-data-admin'].forEach(id => $(id).addEventListener('change', alterar));
    $('controle-ordem').addEventListener('change', () => { $('lista-admin').scrollTop = 0; renderizar(); });
    document.querySelectorAll('[data-controle-status]').forEach(b => b.onclick = () => { $('controle-filtro-status').value = b.dataset.controleStatus; alterar(); });
    const filtros = $('controle-filtros-avancados'), btnFiltros = $('controle-abrir-filtros');
    function mostrarFiltros(v) { filtros.hidden = !v; btnFiltros.setAttribute('aria-expanded', String(v)); }
    btnFiltros.onclick = () => mostrarFiltros(filtros.hidden);
    $('controle-abrir-ordem').onclick = () => { mostrarFiltros(true); $('controle-ordem').focus(); };
    $('controle-abrir-distribuicao').onclick = () => { renderizarDistribuicao(); $('controle-distribuicao-modal').showModal(); };
    $('controle-limpar').onclick = () => { ['controle-busca', 'controle-filtro-motoboy', 'controle-filtro-status'].forEach(id => $(id).value = ''); $('controle-ordem').value = 'recentes'; $('filtro-data-admin').value = hojeISO(); alterar(); };
    $('controle-selecao').onclick = () => { if (lote) return; selecionando = !selecionando; selecionadas.clear(); renderizar(); };
    $('controle-todos').onchange = ev => { selecionadas.clear(); if (ev.target.checked) filtradas().filter(e => e.status === 'Pendente').forEach(e => selecionadas.add(key(e))); renderizar(); };
    $('controle-despachar-lote').onclick = () => executarLote(filtradas().filter(e => e.status === 'Pendente' && selecionadas.has(key(e))), 'despacho');
    $('endereco').addEventListener('input', () => { cancelarGeo(); $('status-geocoding').textContent = ''; });
    $('motoboy').addEventListener('change', () => { if (geoPendente) { cancelarGeo(); $('status-geocoding').textContent = 'Entregador selecionado manualmente.'; } });
    document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.repeat && !$('view-admin').classList.contains('d-none') && !document.querySelector('dialog[open],.modal.show')) { e.preventDefault(); if (!$('controle-cadastrar').disabled) $('form-entrega').requestSubmit(); } });
    setInterval(atualizarEsperaPorTempo, 15000);
    conexaoUI();
  }
  root.marcarTodasNaRotaComoEntregues = () => { const lista = filtradas().filter(e => e.status === 'Na Rota'); return lista.length ? executarLote(lista, 'entregue') : aviso('Nenhuma entrega em rota', 'Não há entregas em rota com os filtros atuais.'); };
  root.GRSControle = { iniciar, renderizar, filtrar, filtradas, criarCard, conectado, leituraOK, erroLeitura, mensagemCadastro, podeCadastrar, ocuparCadastro, inicioGeocode, geocodeValido, fimGeocode, perguntar, aviso };
})(window);
