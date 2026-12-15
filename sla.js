/* GRS - SLA e detalhes da entrega. Sem dependência de Firebase nesta camada. */
(function (root) {
  'use strict';
  const PADRAO = Object.freeze({ ativo: true, ideal: 90, maximo: 120, alerta: 10 });
  const MIN = 60000;
  let offset = 0;
  const escape = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  const texto = v => v == null || v === '' ? 'Não informado' : String(v);
  const ts = v => typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
  const terminal = e => ['Entregue', 'Não Entregue'].includes(e.status);
  function validarConfig(c) {
    return c && typeof c.ativo === 'boolean' && [c.ideal, c.maximo, c.alerta].every(Number.isInteger) && c.ideal > 0 && c.maximo > c.ideal && c.maximo <= 1440 && c.alerta > 0 && c.alerta <= c.maximo - c.ideal;
  }
  function config(c) { return validarConfig(c) ? { ...c } : { ...PADRAO }; }
  function prazo(e) { return config({ ativo: e.sla_ativo !== false, ideal: e.sla_ideal_minutos ?? 90, maximo: e.sla_minutos ?? 120, alerta: e.sla_alerta_minutos ?? 10 }); }
  function agora() { return Date.now() + offset; }
  function ajustarRelogio(v) { if (typeof v === 'number' && Number.isFinite(v)) offset = v; }
  function entradaLegada(e) {
    if (e.importada_excel === true || /^importado de excel$/i.test(String(e.observacoes || '').trim())) return null;
    const d = String(e.data_lancamento || ''); const h = String(e.hora_entrada || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(h)) return null;
    const n = Date.parse(`${d}T${h}:00-03:00`);
    if (!Number.isFinite(n) || new Date(n - 3 * 3600000).toISOString().slice(0, 10) !== d) return null;
    return n;
  }
  function calcular(e, now = agora(), original = false) {
    const p = prazo(e), fim = terminal(e), inicioReal = (!original && ts(e.timestamp_reenvio)) || ts(e.timestamp_entrada), inicio = inicioReal ?? entradaLegada(e);
    if (!p.ativo) return { tipo: 'off', rotulo: 'Prazo não monitorado', p };
    const conclusao = ts(e.timestamp_conclusao), rota = ts(e.timestamp_rota);
    const final = fim ? conclusao : now;
    if (inicio === null || final === null || !Number.isFinite(final) || final < inicio) return { tipo: 'unknown', rotulo: 'Tempo indisponível', p };
    if (!GRSAlmoco.pronto()) return { tipo: 'unknown', rotulo: 'Pausas indisponíveis', p };
    const pausaMs = GRSAlmoco.descontar(e, inicio, final), pausada = !fim && GRSAlmoco.pausada(e);
    const ms = Math.max(0, final - inicio - pausaMs), minutos = Math.floor(ms / MIN), atrasada = ms > p.maximo * MIN;
    const tipo = atrasada ? 'late' : fim && e.status === 'Entregue' ? 'ok' : ms >= (p.maximo - p.alerta) * MIN ? 'critical' : ms >= p.ideal * MIN ? 'warn' : 'ok';
    const rotulo = e.status === 'Não Entregue' ? 'Não entregue' : fim ? (atrasada ? 'Entregue com atraso' : 'Entregue no prazo') : ({ late: 'Entrega atrasada', critical: 'Prazo acabando', warn: 'Atenção ao prazo', ok: 'No prazo' })[tipo];
    const rotaValida = rota !== null && rota >= inicio && rota <= final;
    return { tipo, rotulo: pausada ? "Prazo pausado" : rotulo, p, inicio, final, minutos, ms, atrasada, fim, pausada, pausaMs, estimado: !inicioReal, naoEntregue: e.status === 'Não Entregue', despacho: rotaValida ? Math.floor(Math.max(0, rota - inicio - GRSAlmoco.descontar(e, inicio, rota)) / MIN) : null, tempoRota: rotaValida ? Math.floor(Math.max(0, final - rota - GRSAlmoco.descontar(e, rota, final)) / MIN) : null, restante: Math.max(0, Math.ceil((p.maximo * MIN - ms) / MIN)), atraso: atrasada ? Math.ceil((ms - p.maximo * MIN) / MIN) : 0 };
  }
  function duracao(n) { if (!Number.isFinite(n)) return '—'; return n < 60 ? `${n} min` : `${Math.floor(n / 60)}h ${String(n % 60).padStart(2, '0')}min`; }
  function dataHora(n) { return Number.isFinite(n) ? new Date(n).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }) : '—'; }
  function situacaoClasse(s) { return s.pausada ? 'pause' : s.naoEntregue ? 'unknown' : s.tipo; }
  function textoInline(s) {
    if (s.ms === undefined) return 'Sem base confiável';
    if (s.pausada) return s.atrasada ? `${s.atraso} min de atraso · pausado` : `${s.restante} min restantes · pausado`;
    if (s.fim) return s.naoEntregue ? 'Finalizada sem entrega' : (s.atrasada ? `${s.atraso} min acima do prazo` : 'Finalizada no prazo');
    return s.atrasada ? `${s.atraso} min de atraso` : `${s.restante} min restantes`;
  }
  function compacta(el, e) {
    const s = calcular(e);
    el.className = `grs-sla-chip grs-sla-${situacaoClasse(s)}`;
    el.textContent = s.ms === undefined ? 'Tempo indisponível' : `Tempo: ${s.estimado ? '≈ ' : ''}${duracao(s.minutos)}${s.naoEntregue ? ' · falha' : s.atrasada ? ' · atraso' : s.tipo === 'critical' ? ' · crítico' : s.tipo === 'warn' ? ' · atenção' : ''}`;
    el.title = `${s.rotulo}${s.ms === undefined ? '' : ` • limite ${s.p.maximo} min`}${s.estimado ? ' • início estimado' : ''}`;
    el.setAttribute('aria-label', el.title);
  }
  function barra(el, e) {
    const s = calcular(e);
    const classe = situacaoClasse(s);
    if (s.ms === undefined) {
      el.className = `grs-sla-inline grs-sla-${classe}`;
      el.innerHTML = `<div class="grs-sla-inline-top"><strong>Prazo de entrega</strong><span>${escape(s.rotulo)}</span></div><div class="grs-sla-track mt-1"><div class="grs-sla-fill grs-sla-${classe}" style="width:0%"></div></div><div class="grs-sla-inline-bottom"><span>${escape(s.rotulo)}</span><span>Limite ${s.p.maximo} min</span></div>`;
      return;
    }
    const percentual = Math.min(100, Math.max(0, s.ms / (s.p.maximo * MIN) * 100));
    el.className = `grs-sla-inline grs-sla-${classe}`;
    el.innerHTML = `<div class="grs-sla-inline-top"><strong>${escape(s.rotulo)}</strong><span>${s.estimado ? '≈ ' : ''}${escape(duracao(s.minutos))}</span></div><div class="grs-sla-track mt-1" role="progressbar" aria-label="Tempo de entrega em relação ao prazo máximo" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(percentual)}"><div class="grs-sla-fill grs-sla-${classe}" style="width:${percentual}%"></div></div><div class="grs-sla-inline-bottom"><span>${escape(textoInline(s))}</span><span>Limite ${s.p.maximo} min</span></div>${GRSHistorico.tentativa(e) > 1 && calcular(e, agora(), true).atrasada ? '<div class="small text-danger mt-1">Prazo original ultrapassado</div>' : ''}`;
  }
  function htmlOriginal(e) {
    if (GRSHistorico.tentativa(e) <= 1) return '';
    const original = calcular(e, agora(), true), inicio = GRSHistorico.inicioOriginal(e);
    const fim = terminal(e) ? ts(e.timestamp_conclusao) : agora();
    const total = inicio && fim && fim >= inicio ? duracao(Math.floor((fim - inicio) / MIN)) : '—';
    return `<div class="grs-historico-original mt-2"><div><strong>Tempo desde o cadastro original</strong><small class="d-block text-muted">${escape(original.ms === undefined ? 'Prazo original indisponível' : original.atrasada ? 'Prazo original ultrapassado' : original.naoEntregue ? 'Última tentativa não realizada' : 'Dentro do prazo original')}${original.pausaMs ? ` · ${duracao(Math.floor(original.pausaMs / MIN))} de almoço descontados` : ''}${original.estimado ? ' · estimado' : ''}</small></div><strong>${escape(total)}</strong></div>`;
  }
  function htmlHistorico(e) {
    const eventos = GRSHistorico.eventos(e), n = GRSHistorico.tentativa(e), s = calcular(e);
    const legacy = e.historico_parcial || !e.historico || eventos.some(v => v.legado);
    const labels = { cadastro: ['📦', 'Entrega cadastrada', 'neutral'], atribuicao: ['🛵', 'Entregador atribuído', 'neutral'], troca: ['↔', 'Entregador alterado', 'warn'], despacho: ['🚚', 'Saiu para rota', 'route'], entregue: ['✓', 'Entrega concluída', 'ok'], nao_entregue: ['×', 'Entrega não realizada', 'late'], correcao: ['↶', 'Status corrigido', 'warn'], conferencia: ['✓', 'Nota conferida', 'ok'], estorno: ['↶', 'Conferência reaberta', 'warn'], reenvio: ['↻', 'Entrega reenviada', 'warn'], edicao: ['✎', 'Dados da entrega editados', 'neutral'], retorno_viagem: ['↩', 'Retorno à farmácia registrado', 'route'], retorno_resolvido: ['✓', 'Retorno resolvido sem reenvio', 'neutral'], viagem_encerrada_automaticamente: ['↶', 'Viagem encerrada automaticamente', 'warn'], viagem_cancelada: ['↶', 'Saída cancelada', 'warn'], viagem_saida_atualizada: ['↻', 'Horário de saída atualizado', 'route'] };
    const nome = (id, gravado) => gravado || (id ? opcoes.motoboy(id) : '');
    const descricao = v => { switch (v.tipo) { case 'cadastro': return v.vendedor ? 'Vendedor: ' + v.vendedor : ''; case 'atribuicao': return nome(v.motoboy, v.nome); case 'despacho': case 'entregue': case 'retorno_viagem': if (v.automatico) return v.observacao || 'Marcada como entregue automaticamente. Horário real não informado.'; return [v.motoboy ? nome(v.motoboy, v.nome) : '', v.numero_saida ? 'Saída nº ' + v.numero_saida : '', v.confirmacao_retorno ? 'Confirmada no retorno; horário real da entrega não informado' : ''].filter(Boolean).join(' · '); case 'reenvio': return 'Novo prazo iniciado' + (v.motoboy ? ' · ' + nome(v.motoboy, v.nome) : ''); case 'troca': return `${nome(v.anterior, v.nome_anterior)} → ${nome(v.motoboy, v.nome)}`; case 'nao_entregue': return [v.motivo ? 'Motivo: ' + v.motivo : '', v.confirmacao_retorno ? 'Confirmação no retorno · Saída nº ' + v.numero_saida : ''].filter(Boolean).join(' · '); case 'viagem_saida_atualizada': return 'Saída nº ' + v.numero_saida + ' · Horário anterior: ' + (ts(v.saida_anterior) ? dataHora(v.saida_anterior) : '—') + ' · Inclusão antes da partida'; case 'viagem_encerrada_automaticamente': return 'Saída nº ' + v.numero_saida + ' · Virada do dia; horário real do retorno não informado'; case 'retorno_resolvido': return 'Mantida como não entregue, retirada da fila de retornadas'; case 'viagem_cancelada': return 'Saída nº ' + v.numero_saida + ' · Entrega liberada para novo despacho, sem nova tentativa'; case 'correcao': return `${v.anterior} → ${v.novo} · correção, sem nova tentativa`; case 'estorno': return v.motivo || ''; default: return ''; } };
    const htmlAlteracoes = v => v.tipo === 'edicao' && v.alteracoes ? `<div class="small mt-1">${Object.entries(v.alteracoes).map(([k, a]) => `<div class="mb-1" style="overflow-wrap:anywhere"><strong>${escape(GRSHistorico.camposEdicao[k] || k)}:</strong> ${escape(texto(a.anterior))} → ${escape(texto(a.novo))}</div>`).join('')}</div>` : '';
    const inicio = GRSHistorico.inicioOriginal(e), fimHistorico = terminal(e) ? ts(e.timestamp_conclusao) : agora();
    const pausas = GRSAlmoco.pronto() && inicio && fimHistorico ? GRSAlmoco.trechos(e, inicio, fimHistorico) : [];
    const grupos = new Map(); for (const v of eventos) { const k = GRSHistorico.tentativa(v); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(v); }
    const html = [...grupos].map(([k, lista]) => {
      const primeiro = lista.find(v => ['cadastro', 'reenvio'].includes(v.tipo) && ts(v.timestamp));
      const ultimo = [...lista].reverse().find(v => ['entregue', 'nao_entregue', 'correcao'].includes(v.tipo));
      const fim = k === n && !terminal(e) ? agora() : ultimo && ultimo.tipo !== 'correcao' && !ultimo.automatico ? ts(ultimo.timestamp) : null;
      const dur = primeiro && fim && fim >= primeiro.timestamp ? duracao(Math.floor(Math.max(0, fim - primeiro.timestamp - GRSAlmoco.descontar(e, primeiro.timestamp, fim)) / MIN)) : null;
      const pausasGrupo = pausas.filter(p => p.tentativa === k);
      return `<section class="grs-historico-grupo"><div class="grs-historico-grupo-titulo"><strong>${k}ª tentativa</strong><small>${escape(dur || '')}${k === n && !terminal(e) ? ' · Em andamento' : ''}</small></div><ol class="grs-historico-lista">${lista.map(v => { const [ico, label, cor] = v.automatico ? ['✓', 'Marcada como entregue automaticamente', 'warn'] : (labels[v.tipo] || ['•', 'Alteração registrada', 'neutral']); return `<li><span class="grs-evento-icon grs-evento-${cor}" aria-hidden="true">${ico}</span><div class="grs-evento-text"><div class="grs-evento-top"><strong>${escape(label)}</strong><small>${v.estimado ? '≈ ' : ''}${escape(ts(v.timestamp) ? dataHora(v.timestamp) : 'Horário não registrado')}</small></div>${descricao(v) ? `<div class="text-muted small">${escape(descricao(v))}</div>` : ''}${htmlAlteracoes(v)}${v.legado ? '<small class="text-muted">Registro anterior à atualização</small>' : ''}</div></li>`; }).join('')}</ol>${pausasGrupo.length ? `<div class="grs-almoco-nota mt-2"><strong>Pausas de almoço nesta tentativa</strong>${pausasGrupo.map(p => `<div class="small">${escape(opcoes.motoboy(p.id))} · ${escape(dataHora(p.inicio))} até ${p.aberto ? 'agora (em almoço)' : escape(dataHora(p.fim))} · ${escape(duracao(Math.floor((p.fim - p.inicio) / MIN)))}</div>`).join('')}</div>` : ''}</section>`;
    }).join('');
    return `<div class="row g-2 mb-3">${campo('Tentativas', String(n), 'col-4')}${campo('Espera até saída', duracao(s.despacho === null && e.status === 'Pendente' ? s.minutos : s.despacho), 'col-4')}${campo('Tempo da tentativa', duracao(s.minutos), 'col-4')}</div>${htmlOriginal(e)}${legacy ? '<div class="grs-historico-nota my-3">Histórico parcial: registros antigos exibem apenas informações disponíveis, com horários estimados quando necessário.</div>' : ''}${html || '<div class="text-muted py-3">Ainda não há eventos registrados nesta entrega.</div>'}`;
  }
  function resumo(lista, now = agora()) {
    const medidos = lista.map(e => ({ e, s: calcular(e, now, true) }));
    const validos = medidos.filter(({ e, s }) => e.status === 'Entregue' && s.ms !== undefined && !s.estimado);
    const cumpridos = validos.filter(({ s }) => !s.atrasada).length;
    const atrasadas = medidos.filter(({ s }) => s.ms !== undefined && !s.fim && s.atrasada).length;
    const criticas = medidos.filter(({ s }) => !s.fim && s.tipo === 'critical').length;
    const despachos = validos.map(({ e }) => calcular(e, now)).filter(s => s.despacho !== null);
    return { total: validos.length, cumpridos, atrasadas, criticas, percentual: validos.length ? 100 * cumpridos / validos.length : null, media: validos.length ? Math.round(validos.reduce((a, { s }) => a + s.ms / MIN, 0) / validos.length) : null, mediaDespacho: despachos.length ? Math.round(despachos.reduce((a, s) => a + s.despacho, 0) / despachos.length) : null };
  }
  let modal, selecionada, buscar, opcoes, focoAnterior, aba = "info", editOriginal = null, editandoSalvando = false;
  function criarModal() {
    if (modal) return modal;
    modal = document.createElement('div'); modal.className = 'modal fade'; modal.id = 'modalDetalhesEntrega'; modal.tabIndex = -1; modal.setAttribute('aria-labelledby', 'grs-detalhes-titulo');
    modal.innerHTML = `<div class="modal-dialog modal-xl modal-dialog-centered modal-dialog-scrollable"><div class="modal-content grs-detalhes-shell"><div class="modal-header grs-detalhes-header"><div><small class="opacity-75">Detalhes da entrega</small><h5 id="grs-detalhes-titulo" class="modal-title fw-bold mb-0"></h5></div><button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Fechar"></button></div><div class="grs-detalhes-tabs" role="tablist" aria-label="Detalhes da entrega"><button type="button" role="tab" aria-selected="true" data-grs-tab="info">Informações</button><button type="button" role="tab" aria-selected="false" data-grs-tab="historico">Histórico da entrega</button><button type="button" role="tab" aria-selected="false" data-grs-tab="editar" hidden>Editar entrega</button></div><div class="modal-body" id="grs-detalhes-corpo" role="tabpanel"></div><div class="modal-footer"><button type="button" class="btn btn-secondary btn-sm" data-bs-dismiss="modal">Fechar</button></div></div></div>`;
    document.body.appendChild(modal);
    modal.querySelectorAll("[data-grs-tab]").forEach(b => b.addEventListener("click", () => { if (editandoSalvando || b.dataset.grsTab === aba) return; editOriginal = null; aba = b.dataset.grsTab; atualizarModal(); modal.querySelector("#grs-detalhes-corpo").scrollTop = 0; }));
    modal.addEventListener('hide.bs.modal', ev => { if (editandoSalvando) ev.preventDefault(); });
    modal.addEventListener('hidden.bs.modal', () => { editOriginal = null; selecionada = null; buscar = null; if (focoAnterior?.isConnected) focoAnterior.focus(); focoAnterior = null; });
    return modal;
  }
  function campo(nome, v, classe = 'col-6') { return `<div class="${classe}"><div class="grs-info-item"><div class="grs-detalhes-label">${escape(nome)}</div><div class="grs-detalhes-valor">${escape(texto(v))}</div></div></div>`; }
  function badgeStatus(e) { return ({ Pendente: 'bg-warning text-dark', 'Na Rota': 'bg-primary', Entregue: 'bg-success', 'Não Entregue': 'bg-danger' })[e.status] || 'bg-secondary'; }
  function htmlSLA(e) {
    const s = calcular(e);
    if (s.ms === undefined) return `<section class="grs-sla-painel"><div class="fw-bold">Prazo de entrega</div><small class="text-muted">${escape(s.tipo === 'off' ? 'Monitoramento desativado para esta entrega.' : !GRSAlmoco.pronto() ? 'Aguardando informações sobre pausas dos entregadores.' : 'Não há horários suficientes para calcular o tempo da entrega.')}</small></section>`;
    const percentual = Math.min(100, s.ms / (s.p.maximo * MIN) * 100);
    const situacao = situacaoClasse(s);
    const info = s.pausada ? textoInline(s) : s.fim ? (s.naoEntregue ? 'Finalizada sem entrega' : s.atrasada ? `${s.atraso} min acima do prazo` : 'Finalizada dentro do prazo') : s.atrasada ? `${s.atraso} min de atraso` : `${s.restante} min restantes`;
    return `<section class="grs-sla-painel"><div class="d-flex align-items-center justify-content-between gap-2 flex-wrap"><strong>${GRSHistorico.tentativa(e) > 1 ? "Prazo da tentativa atual" : "Prazo de entrega"}</strong><span class="grs-sla-chip grs-sla-${situacao}">${escape(s.rotulo)}</span></div><div class="d-flex align-items-baseline justify-content-between gap-2 flex-wrap mt-1"><span class="grs-sla-tempo">${s.estimado ? '≈ ' : ''}${duracao(s.minutos)}</span><small class="text-muted">${escape(info)}</small></div><div class="grs-sla-track" role="progressbar" aria-label="Tempo de entrega em relação ao prazo máximo" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(percentual)}"><div class="grs-sla-fill grs-sla-${situacao}" style="width:${percentual}%"></div></div><div class="d-flex justify-content-between flex-wrap gap-1 mt-2 small text-muted"><span>Recomendado: ${s.p.ideal} min · Limite: ${s.p.maximo} min</span><span>${s.pausada ? "Vencimento em pausa" : `Prazo até: ${escape(dataHora(s.inicio + s.p.maximo * MIN + s.pausaMs))}`}</span></div><div class="row g-2 mt-2">${campo('Espera até despacho', s.despacho === null ? (!s.fim && e.status === 'Pendente' ? duracao(s.minutos) : '—') : duracao(s.despacho), 'col-12 col-md-4')}${campo('Tempo em rota', duracao(s.tempoRota), 'col-12 col-md-4')}${campo('Tempo total', duracao(s.minutos), 'col-12 col-md-4')}</div>${s.pausaMs > 0 || s.pausada ? `<small class="d-block text-muted mt-2">${s.pausada ? 'Entregador em almoço. A entrega pode ter sido realizada, mas ainda aguarda confirmação. ' : ''}Tempo descontado de almoço: ${escape(duracao(Math.floor(s.pausaMs / MIN)))}.</small>` : ''}${s.estimado ? '<small class="d-block text-muted mt-2">Estimativa: início de registro antigo, com precisão de minutos.</small>' : ''}</section>`;
  }
  function renderEditar(e, corpo) {
    if (editOriginal) return; // Não reconstruir o formulário a cada atualização do relógio ou Firebase.
    editOriginal = { ...e };
    const bloqueado = GRSHistorico.conferida(e), disabled = bloqueado ? ' disabled' : '';
    const input = (k, classe = 'col-12', max = 500) => `<div class="${classe}"><label class="form-label small fw-bold" for="grs-edit-${k}">${escape(GRSHistorico.camposEdicao[k])}</label><input class="form-control" id="grs-edit-${k}" name="${k}" maxlength="${max}" value="${escape(e[k] ?? '')}" required></div>`;
    const pagamentos = ['Dinheiro', 'Cartão', 'PIX', 'Marcado', 'Pago / Faturado'];
    if (e.pagamento && !pagamentos.includes(e.pagamento)) pagamentos.unshift(String(e.pagamento));
    corpo.innerHTML = `<form id="grs-edit-form"><section class="grs-info-card"><div class="d-flex justify-content-between align-items-center gap-2 flex-wrap mb-2"><strong>Corrigir dados da entrega</strong><span class="badge bg-secondary">DAV #${escape(e.dav)}</span></div><p class="small text-muted mb-3">As alterações ficam registradas no histórico. O entregador, a situação e os horários permanecem os mesmos.</p><div class="row g-3">${input('cliente', 'col-12 col-md-6')}${input('vendedor', 'col-12 col-md-6')}${input('endereco')}<div class="col-12 col-md-6"><label for="grs-edit-valor" class="form-label small fw-bold">Valor (R$)</label><input type="text" inputmode="decimal" class="form-control" name="valor" id="grs-edit-valor" value="${escape(e.valor ?? '')}" required${disabled}></div><div class="col-12 col-md-6"><label for="grs-edit-pagamento" class="form-label small fw-bold">Pagamento</label><select name="pagamento" id="grs-edit-pagamento" class="form-select" required${disabled}>${pagamentos.map(v => `<option value="${escape(v)}"${v === e.pagamento ? ' selected' : ''}>${escape(v)}</option>`).join('')}</select></div><div class="col-12"><label for="grs-edit-obs" class="form-label small fw-bold">Observações</label><textarea name="observacoes" id="grs-edit-obs" class="form-control" rows="3" maxlength="2000">${escape(e.observacoes ?? '')}</textarea></div></div>${bloqueado ? '<div class="alert alert-warning small mt-3 mb-0">Nota conferida: valor e pagamento estão bloqueados até reabrir a conferência.</div>' : ''}<p class="small text-muted mt-3 mb-0">Corrigir o endereço não troca automaticamente o entregador. Use a ação de troca existente se necessário.</p><div class="small mt-2" id="grs-edit-msg" role="status" aria-live="polite"></div><div class="d-flex justify-content-end gap-2 mt-3"><button type="button" class="btn btn-outline-secondary" id="grs-edit-cancelar">Cancelar</button><button type="submit" class="btn btn-custom-primary" id="grs-edit-salvar">Salvar alterações</button></div></section></form>`;
    const form = corpo.querySelector('form'), msg = form.querySelector('#grs-edit-msg'), btn = form.querySelector('#grs-edit-salvar');
    form.querySelector('#grs-edit-cancelar').onclick = () => { editOriginal = null; aba = 'info'; atualizarModal(); };
    form.onsubmit = async ev => {
      ev.preventDefault(); if (editandoSalvando) return;
      const dados = Object.fromEntries(new FormData(form));
      const original = editOriginal;
      editandoSalvando = true; btn.disabled = true; btn.textContent = 'Salvando…';
      const controles = [...form.elements].filter(el => !el.disabled && el !== btn); controles.forEach(el => el.disabled = true);
      msg.textContent = '';
      let r; try { r = await opcoes.editar(original, dados); } catch (err) { r = { erro: 'Não foi possível salvar. Tente novamente.' }; }
      finally { editandoSalvando = false; controles.forEach(el => el.disabled = false); btn.disabled = false; btn.textContent = 'Salvar alterações'; }
      if (r?.ok || r?.semAlteracao) { editOriginal = null; aba = r.ok ? 'historico' : 'info'; atualizarModal(); corpo.scrollTop = 0; }
      else { msg.className = 'small mt-2 text-danger'; msg.textContent = r?.erro || 'Não foi possível salvar.'; }
    };
  }
  function atualizarModal() {
    if (!selecionada || !buscar || !modal) return;
    const e = buscar(selecionada), corpo = modal.querySelector('#grs-detalhes-corpo');
    if (!e) { if (!editandoSalvando) { editOriginal = null; corpo.textContent = 'Esta entrega não está mais disponível.'; } return; }
    const pausada = GRSAlmoco.pausada(e), statusClass = pausada ? 'grs-badge-almoco' : badgeStatus(e);
    const confer = texto(e.status_conferencia || (e.conferida ? 'Conferida' : 'Em aberto'));
    modal.querySelector('#grs-detalhes-titulo').textContent = `DAV #${texto(e.dav)}`;
    modal.querySelectorAll("[data-grs-tab]").forEach(b => b.setAttribute("aria-selected", String(b.dataset.grsTab === aba)));
    modal.querySelector('[data-grs-tab="editar"]').hidden = typeof opcoes.editar !== 'function';
    if (aba === 'editar' && typeof opcoes.editar === 'function') { renderEditar(e, corpo); return; }
    if (aba === "historico") { corpo.innerHTML = htmlHistorico(e); return; }
    corpo.innerHTML = `
      <section class="grs-detalhes-hero mb-3">
        <div>
          <div class="grs-detalhes-kicker">Resumo rápido da entrega</div>
          <div class="d-flex flex-wrap gap-2 mt-2">
            <span class="badge ${statusClass}">${pausada ? "Entregador em almoço" : escape(texto(e.status))}</span>${GRSHistorico.tentativa(e) > 1 ? `<span class="grs-detalhes-pill">${GRSHistorico.tentativa(e)}ª tentativa</span>` : ""}
            <span class="grs-detalhes-pill">🛵 ${escape(texto(opcoes.motoboy(e.motoboy)))}</span>
            <span class="grs-detalhes-pill">💳 ${escape(texto(e.pagamento))}</span>
            <span class="grs-detalhes-pill">📋 ${escape(confer)}</span>
          </div>
        </div>
        <div class="grs-detalhes-preco">${escape(opcoes.moeda(e.valor))}</div>
      </section>
      <div class="row g-3 mb-3">
        <div class="col-lg-7">
          <section class="grs-info-card h-100">
            <div class="grs-section-title">Informações principais</div>
            <div class="row g-3 mt-1">
              ${campo('Cliente', e.cliente, 'col-12 col-md-6')}
              ${campo('Vendedor', e.vendedor, 'col-12 col-md-6')}
              ${campo('Endereço', e.endereco, 'col-12')}
              ${campo('Data de lançamento', opcoes.data(e), 'col-12 col-md-6')}
              ${e.motivo_nao_entrega ? campo('Motivo da não entrega', e.motivo_nao_entrega, 'col-12') : ''}
            </div>
          </section>
        </div>
        <div class="col-lg-5">
          <section class="grs-info-card h-100">
            <div class="grs-section-title">Operação e horários</div>
            <div class="grs-tempo-grid mt-2">
              <div class="grs-tempo-box"><span>${GRSHistorico.tentativa(e) > 1 ? "Reenvio" : "Entrada"}</span><strong>${escape(ts(e.timestamp_reenvio) ? dataHora(e.timestamp_reenvio) : ts(e.timestamp_entrada) ? dataHora(e.timestamp_entrada) : texto(e.hora_entrada))}</strong></div>
              <div class="grs-tempo-box"><span>Despacho</span><strong>${escape(ts(e.timestamp_rota) ? dataHora(e.timestamp_rota) : texto(e.hora_na_rota))}</strong></div>
              <div class="grs-tempo-box"><span>${e.confirmacao_no_retorno ? "Confirmação no retorno" : "Conclusão"}</span><strong>${escape(ts(e.timestamp_conclusao) ? dataHora(e.timestamp_conclusao) : texto(e.hora_conclusao))}</strong></div>
            </div>
            <div class="row g-3 mt-1">
              ${campo('Observações', e.observacoes || 'Nenhuma', 'col-12')}
            </div>
          </section>
        </div>
      </div>
      ${pausada ? `<div class="grs-almoco-nota mb-3">Entregador em almoço. Situação anterior: ${escape(e.status)}. A entrega pode já ter sido realizada; aguardando confirmação.</div>` : ""}${e.confirmacao_no_retorno ? '<div class="grs-historico-nota mb-3">Horário de confirmação na farmácia. O horário exato da entrega ao cliente não foi informado.</div>' : ""}${htmlSLA(e)}${htmlOriginal(e)}`;
  }
  function abrir(e, lookup, opts) { if (!e) return; editOriginal = null; aba = "info"; focoAnterior = document.activeElement; selecionada = String(e.firebaseKey || e.id); buscar = lookup; opcoes = opts; criarModal(); atualizarModal(); bootstrap.Modal.getOrCreateInstance(modal).show(); }
  function tornarClicavel(el, fn) {
    el.classList.add('grs-entrega-clicavel'); el.tabIndex = 0; el.title = 'Clique para ver os detalhes da entrega';
    const interativo = t => t.closest('button, a, select, input, textarea, label, [role="button"]');
    el.addEventListener('click', ev => { if (!interativo(ev.target)) fn(); });
    el.addEventListener('keydown', ev => { if (ev.target === el && ['Enter', ' '].includes(ev.key)) { ev.preventDefault(); fn(); } });
  }
  root.GRSSLA = { PADRAO, validarConfig, config, agora, ajustarRelogio, calcular, compacta, barra, resumo, duracao, abrir, atualizarModal, tornarClicavel };
})(typeof window !== 'undefined' ? window : globalThis);
