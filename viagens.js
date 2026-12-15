/* GRS - viagens administrativas. As DAVs continuam independentes. */
(function (root) {
  'use strict';
  const H = root.GRSHistorico;
  const ts = v => typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
  const dia = n => new Date(n - 10800000).toISOString().slice(0, 10);
  const local = n => ts(n) ? new Date(n - 10800000).toISOString().slice(0, 16) : '';
  const parseLocal = s => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) ? Date.parse(s + ':00-03:00') : NaN;
  const entries = o => Object.entries(o || {});
  const lista = (v, id, data) => entries(v).filter(([, x]) => x && String(x.motoboy) === String(id) && (!data || x.data === data)).map(([chave, x]) => ({ ...x, chave })).sort((a, b) => (b.numero_saida - a.numero_saida) || (Number(b.timestamp_saida) - Number(a.timestamp_saida)));
  const ativa = (v, id) => lista(v, id).find(x => x.status === 'aberta');
  const validaId = id => ['1', '2', '3', '4'].includes(String(id));
  const antiga = (v, now) => v?.status === 'aberta' && /^\d{4}-\d{2}-\d{2}$/.test(v.data || '') && v.data < dia(now) && ts(v.timestamp_saida) && dia(v.timestamp_saida) < dia(now);
  function elegivel(e, id, data, viagens) { return !!e && String(e.motoboy) === String(id) && e.status === 'Pendente' && !H.conferida(e) && (!e.viagem_atual_id || viagens?.[e.viagem_atual_id]?.status !== 'aberta') && (dataEntrega(e) === data || H.pendenciaProtegida(e)); }
  // Fechamento administrativo: não inventar retorno físico nem duração.
  function encerrarAntigasModelo(raiz, { stamp, now, eventKey, nomes }) {
    if (!raiz || !eventKey) return { erro: 'Dados não disponíveis.' };
    const viagens = { ...(raiz.viagens || {}) }, entregas = { ...(raiz.entregas || {}) }; let total = 0;
    for (const [chave, v] of entries(viagens)) {
      if (!antiga(v, now)) continue;
      const resultados = {};
      // Uma tentativa de hoje indevidamente vinculada exige revisão manual.
      if (entries(v.entregas).some(([k, m]) => { const e = entregas[k]; return e && e.viagem_atual_id === chave && String(e.motoboy) === String(v.motoboy) && H.tentativa(e) === m.tentativa && ['Pendente', 'Na Rota'].includes(e.status) && !H.pendenciaProtegida(e) && !H.podeEncerrarAutomaticamente(e, now); })) continue;
      for (const [k, m] of entries(v.entregas)) {
        let e = entregas[k];
        if (!e || e.viagem_atual_id !== chave || String(e.motoboy) !== String(v.motoboy) || H.tentativa(e) !== m.tentativa) { resultados[k] = { status: 'Retirada da viagem' }; continue; }
        if (H.podeEncerrarAutomaticamente(e, now)) e = H.mudar(e, e, 'encerramento_automatico', { nomes }, eventKey + '_entrega', stamp, now) || e;
        e = H.anotar(e, eventKey + '_viagem', stamp, { tipo: 'viagem_encerrada_automaticamente', viagem_id: chave, numero_saida: v.numero_saida }); delete e.viagem_atual_id; entregas[k] = e;
        resultados[k] = { status: e.status, ...(e.motivo_nao_entrega ? { motivo: e.motivo_nao_entrega } : {}), ...(e.encerramento_automatico?.tentativa === H.tentativa(e) && !e.timestamp_conclusao ? { automatico: true } : {}), ...(e.timestamp_conclusao ? { timestamp_conclusao: e.timestamp_conclusao } : {}) };
      }
      viagens[chave] = { ...v, status: 'encerrada', encerramento_automatico: stamp, resultados }; delete viagens[chave].timestamp_retorno; total++;
    }
    return total ? { dados: { ...raiz, viagens, entregas } } : { erro: 'Nenhuma viagem antiga elegível para encerramento.' };
  }

  function dataEntrega(e) { const d = String(e.data_lancamento || e.dataLancamento || e.data || '').trim(); const original = /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : /^\d{2}\/\d{2}\/\d{4}$/.test(d) ? d.split('/').reverse().join('-') : Number(e.id) > 100000000000 && Number.isFinite(new Date(Number(e.id)).getTime()) ? dia(Number(e.id)) : ''; return H.dataOperacao(e, original); }
  const nomesOpts = (nomes, extra = {}) => ({ nomes, ...extra });
  function partida(raiz, { id, chave, selecionadas, stamp, now, nomes }) {
    if (!raiz || typeof raiz !== 'object') return { erro: 'O Firebase ainda não forneceu os dados da operação. Nenhuma saída foi registrada. Tente novamente.' };
    if (!validaId(id)) return { erro: 'Entregador inválido. Abra novamente a aba do motoboy.' };
    if (!chave || !Array.isArray(selecionadas) || !selecionadas.length) return { erro: 'Selecione pelo menos uma entrega válida para registrar a saída.' };
    const aberta = ativa(raiz.viagens, id);
    if (aberta) return { erro: `Já existe a saída nº ${aberta.numero_saida || '—'} aberta para este entregador. Atualize a tela e registre o retorno antes de uma nova saída.` };
    if (raiz.configuracoes?.almocos?.[id]?.ativa) return { erro: 'Encerre o almoço antes de registrar a saída.' };
    const data = dia(now), v = { ...(raiz.viagens || {}) }, entregas = { ...(raiz.entregas || {}) };
    if (v[chave]) return { erro: 'Esta saída já existe.' };
    const numero = 1 + Math.max(0, ...lista(v, id, data).map(x => Number(x.numero_saida) || 0));
    const membros = {};
    for (const esperado of selecionadas) {
      const k = esperado.firebaseKey, e = entregas[k];
      if (!k || membros[k] || !elegivel(e, id, data, v)) return { erro: 'Uma entrega deixou de estar disponível. Confira a seleção e tente novamente.' };
      const novo = H.mudar(e, esperado, 'despacho', nomesOpts(nomes, { viagem: { id: chave, numero } }), chave + '_saida', stamp, now);
      if (!novo) return { erro: 'Uma entrega mudou enquanto a janela estava aberta.' };
      entregas[k] = { ...novo, viagem_atual_id: chave };
      membros[k] = { dav: String(e.dav || ''), cliente: String(e.cliente || ''), tentativa: H.tentativa(e), valor: String(e.valor ?? ''), pagamento: String(e.pagamento || '') };
    }
    v[chave] = { motoboy: String(id), nome: String(nomes[id] || ''), numero_saida: numero, data, timestamp_saida: stamp, status: 'aberta', entregas: membros };
    return { dados: { ...raiz, entregas, viagens: v } };
  }
  // Reversão manual: remover a entrega da composição da saída aberta, sem
  // apagar seu histórico nem registrar um retorno físico. Uma única transação.
  function retirarDaSaida(raiz, { esperado, eventKey, stamp, now, nomes }) {
    const k = esperado?.firebaseKey, chave = esperado?.viagem_atual_id;
    const e = raiz?.entregas?.[k], v = raiz?.viagens?.[chave];
    if (!k || !chave || !eventKey || !e || esperado.status !== 'Na Rota' || e.status !== 'Na Rota' || e.viagem_atual_id !== chave || e.timestamp_rota !== esperado.timestamp_rota) return { erro: 'A entrega ou a saída mudou. Confira a lista e tente novamente.' };
    const m = v?.entregas?.[k];
    if (v?.status === 'aberta' && (String(v.motoboy) !== String(e.motoboy) || (m && H.tentativa(e) !== m.tentativa))) return { erro: 'O vínculo com a saída mudou. Atualize a tela e confira a viagem.' };
    const n = H.mudar(e, esperado, 'voltar', nomesOpts(nomes), eventKey, stamp, now);
    if (!n || n.status !== 'Pendente' || n.viagem_atual_id) return { erro: 'Não foi possível voltar a entrega. Nenhuma alteração foi gravada.' };
    const entregas = { ...raiz.entregas, [k]: n };
    // Viagens encerradas são registros históricos; não reescrevê-las.
    if (v?.status !== 'aberta' || !m) return { dados: { ...raiz, entregas } };
    const membros = { ...v.entregas }; delete membros[k];
    const atualizada = { ...v, entregas: membros };
    return { dados: { ...raiz, entregas, viagens: { ...raiz.viagens, [chave]: atualizada } } };
  }
  // Inclusão excepcional antes da partida física. Não cria nova saída nem tentativa.
  function podeIncluir(v, entregas, id, now) {
    if (!v || v.status !== 'aberta' || String(v.motoboy) !== String(id) || v.data !== dia(now) || !ts(v.timestamp_saida) || now < v.timestamp_saida) return false;
    return entries(v.entregas).every(([k, m]) => {
      const e = entregas[k];
      if (!e || e.viagem_atual_id !== v.chave || String(e.motoboy) !== String(id) || H.tentativa(e) !== m.tentativa || e.status !== 'Na Rota' || H.conferida(e) || !ts(e.timestamp_rota) || e.timestamp_rota > now) return false;
      const eventos = H.eventos(e).filter(x => H.tentativa(x) === m.tentativa);
      const despachos = eventos.filter(x => ['despacho', 'viagem_saida_atualizada'].includes(x.tipo) && x.viagem_id === v.chave && x.timestamp === e.timestamp_rota && x.chave);
      return despachos.length === 1 && !eventos.some(x => ['entregue', 'nao_entregue', 'conferencia'].includes(x.tipo) && (!ts(x.timestamp) || x.timestamp >= despachos[0].timestamp));
    });
  }
  function incluir(raiz, { id, chave, esperada, selecionadas, stamp, now, nomes, eventKey }) {
    const v = raiz?.viagens?.[chave];
    if (!v || !esperada || !eventKey || v.status !== 'aberta' || String(v.motoboy) !== String(id) || v.timestamp_saida !== esperada.timestamp_saida || JSON.stringify(Object.keys(v.entregas || {}).sort()) !== JSON.stringify(Object.keys(esperada.entregas || {}).sort())) return { erro: 'A saída mudou. Reabra a inclusão para conferir os dados.' };
    if (raiz.configuracoes?.almocos?.[id]?.ativa) return { erro: 'Encerre o almoço antes de adicionar entregas.' };
    const entregas = { ...(raiz.entregas || {}) }, membros = { ...v.entregas };
    if (!podeIncluir({ ...v, chave }, entregas, id, now)) return { erro: 'A saída já sofreu alterações ou possui entregas finalizadas. Não é possível corrigir a partida.' };
    if (!Array.isArray(selecionadas) || !selecionadas.length) return { erro: 'Selecione pelo menos uma entrega pendente.' };
    for (const esperado of selecionadas) {
      const k = esperado.firebaseKey, e = entregas[k];
      if (!k || membros[k] || !elegivel(e, id, dia(now), raiz.viagens)) return { erro: 'Uma nova entrega deixou de estar disponível. Confira a seleção.' };
      const novo = H.mudar(e, esperado, 'despacho', nomesOpts(nomes, { viagem: { id: chave, numero: v.numero_saida } }), eventKey + '_inclusao', stamp, now);
      if (!novo) return { erro: 'Uma entrega mudou durante a inclusão.' };
      entregas[k] = { ...novo, viagem_atual_id: chave };
      membros[k] = { dav: String(e.dav || ''), cliente: String(e.cliente || ''), tentativa: H.tentativa(e), valor: String(e.valor ?? ''), pagamento: String(e.pagamento || '') };
    }
    for (const [k, m] of entries(v.entregas)) {
      const e = entregas[k], anterior = H.eventos(e).find(x => H.tentativa(x) === m.tentativa && ['despacho', 'viagem_saida_atualizada'].includes(x.tipo) && x.viagem_id === chave && x.timestamp === e.timestamp_rota && x.chave);
      const atualizado = H.anotar(e, eventKey + '_saida_atualizada', stamp, { tipo: 'viagem_saida_atualizada', viagem_id: chave, numero_saida: v.numero_saida, motoboy: String(id), nome: String(nomes[id] || ''), despacho_substituido: anterior.chave, saida_anterior: e.timestamp_rota });
      entregas[k] = { ...atualizado, timestamp_rota: stamp, hora_na_rota: H.hora(now) };
    }
    const audit = { timestamp: stamp, motivo: 'Inclusão de ' + selecionadas.length + ' entrega(s) antes da partida (inclusão autorizada pelo operador)', saida_anterior: v.timestamp_saida, saida_nova: stamp, entregas_adicionadas: selecionadas.map(e => e.firebaseKey) };
    return { dados: { ...raiz, entregas, viagens: { ...raiz.viagens, [chave]: { ...v, timestamp_saida: stamp, entregas: membros, correcoes: { ...(v.correcoes || {}), [eventKey]: audit } } } } };
  }
  function retorno(raiz, { chave, id, decisoes, stamp, now, nomes, eventKey }) {
    const v = raiz?.viagens?.[chave];
    if (!v || v.status !== 'aberta' || String(v.motoboy) !== String(id)) return { erro: 'Esta viagem já foi encerrada ou não está disponível.' };
    if (!ts(v.timestamp_saida) || now < v.timestamp_saida) return { erro: 'Horário de saída inválido. Aguarde a sincronização.' };
    if (JSON.stringify(Object.keys(v.entregas || {}).sort()) !== JSON.stringify(Object.keys(decisoes || {}).sort())) return { erro: 'A lista de entregas da saída mudou. Reabra o retorno para conferi-la.' };
    const entregas = { ...(raiz.entregas || {}) }, resultados = {};
    for (const [k, m] of entries(v.entregas)) {
      let e = entregas[k]; const escolha = decisoes[k];
      const vinculada = e && e.viagem_atual_id === chave && String(e.motoboy) === String(id) && H.tentativa(e) === m.tentativa;
      if (!vinculada) {
        if (escolha?.tipo !== 'desvinculada') return { erro: 'Uma entrega foi alterada durante a conferência. Reabra o retorno para atualizar a lista.' };
        resultados[k] = { status: 'Retirada da viagem', motivo: 'Entrega excluída, reatribuída, corrigida ou reenviada antes do retorno' }; continue;
      }
      if (!escolha || escolha.status !== e.status || escolha.tipo === 'desvinculada') return { erro: 'Uma entrega mudou durante a conferência. Reabra o retorno.' };
      if (e.status === 'Na Rota') {
        const acao = ({ Entregue: 'entregue', 'Não Entregue': 'nao_entregue', Pendente: 'voltar' })[escolha.resultado];
        if (!acao || acao === 'nao_entregue' && !String(escolha.motivo || '').trim()) return { erro: 'Informe o resultado e o motivo de todas as entregas não realizadas.' };
        const n = H.mudar(e, e, acao, nomesOpts(nomes, { motivo: escolha.motivo, retorno: { id: chave, numero: v.numero_saida } }), eventKey + '_resultado', stamp, now);
        if (!n) return { erro: 'Não foi possível atualizar uma das entregas.' }; e = n;
      } else if (!['Entregue', 'Não Entregue', 'Pendente'].includes(e.status)) return { erro: 'Situação de entrega desconhecida.' };
      // A conclusão individual anterior não é sobrescrita. O retorno tem evento próprio.
      e = H.anotar(e, eventKey + '_retorno', stamp, { tipo: 'retorno_viagem', viagem_id: chave, numero_saida: v.numero_saida, motoboy: String(id), nome: String(nomes[id] || '') });
      delete e.viagem_atual_id; if (e.status === 'Pendente') e.retorno_pendente = stamp; entregas[k] = e;
      resultados[k] = { status: e.status, ...(e.motivo_nao_entrega ? { motivo: String(e.motivo_nao_entrega) } : {}), ...(e.timestamp_conclusao ? { timestamp_conclusao: e.timestamp_conclusao } : {}) };
    }
    return { dados: { ...raiz, entregas, viagens: { ...(raiz.viagens || {}), [chave]: { ...v, status: 'encerrada', timestamp_retorno: stamp, resultados } } } };
  }
  // Cancela uma saída registrada antes da partida real, sem criar nova tentativa.
  function cancelar(raiz, { chave, id, stamp, now, nomes, eventKey }) {
    const v = raiz?.viagens?.[chave];
    if (!v || v.status !== 'aberta' || String(v.motoboy) !== String(id)) return { erro: 'Esta saída não está mais aberta. Atualize a tela.' };
    if (!eventKey || !ts(v.timestamp_saida) || now < v.timestamp_saida) return { erro: 'Aguarde a sincronização dos horários e tente novamente.' };
    const entregas = { ...(raiz.entregas || {}) }, resultados = {};
    for (const [k, m] of entries(v.entregas)) {
      const e = entregas[k];
      if (!e || e.viagem_atual_id !== chave || String(e.motoboy) !== String(id) || H.tentativa(e) !== m.tentativa) {
        resultados[k] = { status: 'Retirada da viagem', motivo: 'Vínculo alterado anteriormente; registro preservado' }; continue;
      }
      if (!['Na Rota', 'Pendente'].includes(e.status) || H.conferida(e)) return { erro: 'Uma entrega desta saída já foi finalizada ou conferida. Registre o retorno normal para preservar os resultados.' };
      let n = e.status === 'Na Rota' ? H.mudar(e, e, 'voltar', nomesOpts(nomes, { cancelamento: true }), eventKey + '_voltar', stamp, now) : { ...e };
      if (!n) return { erro: 'Não foi possível liberar uma entrega. Nenhuma alteração foi gravada.' };
      n = H.anotar(n, eventKey + '_viagem_cancelada', stamp, { tipo: 'viagem_cancelada', viagem_id: chave, numero_saida: v.numero_saida, motoboy: String(id), nome: String(nomes[id] || '') });
      delete n.viagem_atual_id; n.retorno_pendente = e.data_retomada || H.pendenciaProtegida(e) ? stamp : false;
      entregas[k] = n; resultados[k] = { status: 'Pendente', motivo: 'Saída cancelada antes da partida' };
    }
    return { dados: { ...raiz, entregas, viagens: { ...(raiz.viagens || {}), [chave]: { ...v, status: 'cancelada', timestamp_cancelamento: stamp, resultados } } } };
  }
  function corrigir(raiz, { chave, esperada, saida, fim, motivo, stamp, now, eventKey }) {
    const v = raiz?.viagens?.[chave];
    if (!v || v.status === 'cancelada' || v.status !== esperada.status || v.timestamp_saida !== esperada.timestamp_saida || v.timestamp_retorno !== esperada.timestamp_retorno) return { erro: 'A viagem mudou. Abra novamente.' };
    if (!ts(saida) || dia(saida) !== v.data || saida > now || (v.status === 'encerrada' && (!ts(fim) || fim < saida || fim > now)) || !String(motivo || '').trim()) return { erro: 'Confira os horários, a data original da saída e o motivo.' };
    if (saida === v.timestamp_saida && (v.status !== 'encerrada' || fim === v.timestamp_retorno)) return { erro: 'Nenhuma alteração de horário.' };
    const outro = lista(raiz.viagens, v.motoboy).find(x => x.chave !== chave && x.status !== 'cancelada' && !(x.status === 'encerrada' && !ts(x.timestamp_retorno)) && ts(x.timestamp_saida) && saida < (ts(x.timestamp_retorno) || Infinity) && (v.status === 'encerrada' ? fim : Infinity) > x.timestamp_saida);
    if (outro) return { erro: 'Os horários informados se sobrepõem a outra saída deste entregador.' };
    const audit = { timestamp: stamp, motivo: String(motivo).trim(), saida_anterior: v.timestamp_saida, saida_nova: saida, ...(v.status === 'encerrada' ? { retorno_anterior: v.timestamp_retorno, retorno_novo: fim } : {}) };
    const novo = { ...v, timestamp_saida: saida, ...(v.status === 'encerrada' ? { timestamp_retorno: fim } : {}), correcoes: { ...(v.correcoes || {}), [eventKey]: audit } };
    return { dados: { ...raiz, viagens: { ...raiz.viagens, [chave]: novo } } };
  }
  // Mantém uma escuta na raiz durante a transação: once('value') pode liberar
  // o cache completo antes do primeiro callback da transação no SDK RTDB.
  // Nunca usa a leitura anterior como base para escrever por cima do estado atual.
  async function transacionar(ref, fn, opts) {
    let escuta, timeout;
    try {
      await new Promise((resolve, reject) => {
        timeout = setTimeout(() => reject(new Error('Tempo de sincronização excedido. Tente novamente.')), 15000);
        escuta = () => { clearTimeout(timeout); resolve(); };
        ref.on('value', escuta, err => { clearTimeout(timeout); reject(err); });
      });
      let erro = 'A operação não foi concluída.';
      const r = await ref.transaction(atual => {
        if (atual === null || atual === undefined) { erro = 'Dados ainda não sincronizados no Firebase. Nenhuma alteração foi gravada. Tente novamente.'; return; }
        const x = fn(atual, opts);
        if (x.erro) { erro = x.erro; return; }
        return x.dados;
      }, undefined, false);
      return r.committed ? { ok: true } : { erro };
    } finally { clearTimeout(timeout); if (escuta) ref.off('value', escuta); }
  }
  const model = { partida, retirarDaSaida, incluir, podeIncluir, retorno, cancelar, corrigir, lista, ativa, dia, transacionar, encerrarAntigasModelo, elegivel };
  root.GRSViagensModelo = model;
  if (typeof document === 'undefined') return;
  let dados = {}, pronto = false, falha = false, ocupado = false, modal;
  const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  const el = id => document.getElementById(id);
  const motorista = () => new URLSearchParams(location.search).get('m');
  const hoje = () => dia(GRSSLA.agora());
  const dataFiltro = () => el('filtro-data-motoboy')?.value || hoje();
  const pendentes = id => root.entregasGlobais.filter(e => elegivel(e, id, hoje(), dados)).sort((a, b) => Number(H.retornoPendente(b)) - Number(H.retornoPendente(a)) || H.ordenar(b, a));
  const nomes = () => Object.fromEntries(Object.entries(nomesMotoboys).map(([k, v]) => [k, v.nome]));
  const hh = n => ts(n) ? H.hora(n) : '—';
  const dur = n => GRSSLA.duracao(Math.max(0, Math.floor(n / 60000)));
  const dt = n => ts(n) ? new Date(n).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }) : '—';
  const lookup = k => root.entregasGlobais.find(e => e.firebaseKey === k);
  const online = () => GRSControle.conectado();
  function renderizar() {
    const painel = el('viagens-painel'), id = motorista(); if (!painel || !validaId(id)) return;
    const v = ativa(dados, id), data = dataFiltro(), diaLista = lista(dados, id, data).filter(x => x.status !== 'cancelada'), n = pendentes(id).length, almoço = GRSAlmoco.ativa(id), historica = data !== hoje();
    const ultimo = diaLista.filter(x => ts(x.timestamp_retorno)).sort((a, b) => b.timestamp_retorno - a.timestamp_retorno)[0];
    const status = !pronto ? (falha ? 'Controle de saídas indisponível' : 'Carregando saídas…') : v ? (almoço ? 'Viagem aberta · em almoço' : 'Em viagem') : almoço ? 'Em almoço' : 'Sem viagem registrada em aberto';
    const extra = v ? `Saída nº ${v.numero_saida} · ${hh(v.timestamp_saida)} · ${entries(v.entregas).length} entregas · ${ts(v.timestamp_saida) ? dur(GRSSLA.agora() - v.timestamp_saida) : '—'} fora${n ? ' · ' + n + ' pendente(s) fora da viagem' : ''}${v.data !== hoje() ? ' · ' + esc(v.data) : ''}` : `${diaLista.length} saída(s) ${historica ? 'na data' : 'hoje'}${ultimo ? ' · Último retorno ' + hh(ultimo.timestamp_retorno) : ''}`;
    const bloqueado = ocupado || !pronto || !online() || !carregouEntregas || (!v && (almoço || !GRSAlmoco.pronto() || !n || historica));
    // A ação deve permanecer visível enquanto existir uma saída aberta.
    // Somente a disponibilidade muda; não relaxar as validações da transação.
    const motivoInclusao = !v ? '' : ocupado ? 'Aguarde a operação em andamento.' : !pronto || !carregouEntregas ? 'Aguarde a sincronização.' : !online() ? 'Sem conexão. Aguarde a reconexão.' : historica ? 'Selecione a data de hoje.' : !GRSAlmoco.pronto() ? 'Aguarde a sincronização do almoço.' : almoço ? 'Encerre o almoço antes de adicionar entregas.' : !n ? 'Nenhuma entrega pendente disponível.' : !podeIncluir(v, Object.fromEntries(entries(v.entregas).map(([k]) => [k, lookup(k)])), id, GRSSLA.agora()) ? 'A saída possui entregas finalizadas ou dados incompatíveis. Confira a viagem.' : '';
    const podeAdicionar = !!v && !motivoInclusao;
    painel.innerHTML = `<div class="grs-viagens-bar"><div class="grs-viagens-situacao"><span class="grs-viagens-dot ${v ? 'is-rota' : almoço ? 'is-almoco' : ''}"></span><div><strong>${esc(status)}</strong><small>${esc(extra)}</small></div></div><div class="grs-viagens-acoes">${v ? `<button type="button" class="btn btn-sm btn-outline-secondary grs-adicionar-saida" id="viagem-adicionar" ${podeAdicionar ? '' : 'disabled'} title="${esc(motivoInclusao || 'Adicionar entregas pendentes à saída atual')}">+ Adicionar à saída (${n})</button>` : ''}<button type="button" class="btn btn-sm btn-custom-primary" id="viagem-acao" ${bloqueado ? 'disabled' : ''}>${v ? 'Registrar retorno' : `Registrar saída (${n})`}</button>${v ? `<button type="button" class="btn btn-sm btn-outline-danger" id="viagem-cancelar" ${bloqueado ? 'disabled' : ''}>Cancelar saída</button>` : ''}<button type="button" class="btn btn-sm btn-outline-secondary" id="viagem-historico" ${!pronto ? 'disabled' : ''}>Histórico de saídas</button></div></div>${v && n > 0 && motivoInclusao ? `<div class="small text-muted px-3 pb-2">${esc(motivoInclusao)}</div>` : ''}${!pronto && falha ? '<div class="small text-muted px-3 pb-2">Não foi possível ler as viagens. Os controles individuais continuam disponíveis.</div>' : ''}`;
    el('viagem-acao').onclick = () => v ? abrirRetorno(v) : abrirSaida(id);
    if (el('viagem-adicionar')) el('viagem-adicionar').onclick = () => abrirInclusao(v);
    if (el('viagem-cancelar')) el('viagem-cancelar').onclick = () => abrirCancelamento(v);
    el('viagem-historico').onclick = () => abrirHistorico(id, data);
  }
  function abrir(titulo, html, rodape = '') {
    if (!modal) { modal = document.createElement('div'); modal.className = 'modal fade'; modal.id = 'modalViagem'; modal.tabIndex = -1; modal.setAttribute('aria-labelledby', 'viagem-titulo'); modal.innerHTML = '<div class="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable"><div class="modal-content grs-detalhes-shell"><div class="modal-header grs-detalhes-header"><h5 class="modal-title" id="viagem-titulo"></h5><button class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Fechar"></button></div><div class="modal-body" id="viagem-corpo"></div><div class="px-3 small text-danger" id="viagem-erro" role="alert"></div><div class="modal-footer" id="viagem-rodape"></div></div></div>'; document.body.appendChild(modal); modal.addEventListener('hide.bs.modal', ev => { if (ocupado) ev.preventDefault(); }); }
    el('viagem-titulo').textContent = titulo; el('viagem-corpo').innerHTML = html; el('viagem-erro').textContent = ''; el('viagem-rodape').innerHTML = '<button type="button" class="btn btn-secondary btn-sm" data-bs-dismiss="modal">Fechar</button>' + rodape; bootstrap.Modal.getOrCreateInstance(modal).show();
  }
  function msg(s) { if (el('viagem-erro')) el('viagem-erro').textContent = s; }
  async function gravar(fn, opts) {
    if (ocupado) return false; if (!online()) { msg('Sem conexão. Aguarde a reconexão.'); return false; }
    ocupado = true; renderizar(); const botao = el('viagem-confirmar'); const campos = [...modal.querySelectorAll('input,select,textarea,button')].filter(x => !x.disabled); campos.forEach(x => x.disabled = true);
    try {
      // A raiz é comum às viagens e entregas; a escuta permanece até a conclusão.
      const r = await transacionar(db.ref(), fn, opts);
      if (!r.ok) { msg(r.erro); return false; } return true;
    } catch (e) { msg('Não foi possível gravar a viagem: ' + e.message); return false; }
    finally { ocupado = false; renderizar(); campos.forEach(x => { if (x.isConnected) x.disabled = false; }); }
  }
  function fechar() { bootstrap.Modal.getOrCreateInstance(modal).hide(); }
  const confirmar = label => `<button type="button" class="btn btn-custom-primary" id="viagem-confirmar">${esc(label)}</button>`;
  function abrirSaida(id) {
    const lista = pendentes(id); if (!lista.length) return;
    abrir('Registrar saída · ' + nomeMotoboy(id), `<p class="text-muted small mb-2">Selecione apenas as entregas que o entregador está levando agora. As demais continuam pendentes. Para contar uma saída, utilize este botão, inclusive quando houver uma única entrega.</p><label class="grs-viagem-todas"><input type="checkbox" id="viagem-todas" checked> Selecionar todas as pendentes disponíveis</label><div class="grs-viagem-lista">${lista.map((e, i) => `<label class="grs-viagem-item"><input type="checkbox" class="viagem-escolha" data-i="${i}" checked><span class="flex-grow-1"><strong>#${esc(e.dav)} · ${esc(e.cliente)}</strong><small>${esc(e.endereco)}</small></span><strong>${esc(formatarMoeda(e.valor))}</strong></label>`).join('')}</div>`, confirmar('Registrar saída'));
    const checks = [...modal.querySelectorAll('.viagem-escolha')], todos = el('viagem-todas'), btn = el('viagem-confirmar');
    function contar() { const n = checks.filter(x => x.checked).length; todos.checked = n === checks.length; todos.indeterminate = n > 0 && n < checks.length; btn.textContent = `Registrar saída (${n})`; btn.disabled = !n || ocupado; }
    todos.onchange = () => { checks.forEach(x => x.checked = todos.checked); contar(); }; checks.forEach(x => x.onchange = contar); contar();
    btn.onclick = async () => { const sel = checks.filter(x => x.checked).map(x => lista[Number(x.dataset.i)]); if (!sel.length) return; const key = db.ref('viagens').push().key; if (await gravar(partida, { id, chave: key, selecionadas: sel, stamp: timestampServidor(), now: GRSSLA.agora(), nomes: nomes() })) { fechar(); exibirToastConfirmacao('Saída registrada!'); } };
  }
  function abrirInclusao(v) {
    const lista = pendentes(v.motoboy); if (!lista.length) return;
    abrir('Adicionar à saída · ' + nomeMotoboy(v.motoboy), `<p class="text-muted small">Saída nº ${esc(v.numero_saida)} · ${esc(hh(v.timestamp_saida))} · ${entries(v.entregas).length} entregas. Selecione as novas DAVs. A hora de saída de toda a viagem será atualizada ao confirmar, sem reiniciar os prazos.</p><label class="grs-viagem-todas"><input type="checkbox" id="viagem-todas" checked> Selecionar todas as pendentes disponíveis</label><div class="grs-viagem-lista">${lista.map((e, i) => `<label class="grs-viagem-item"><input type="checkbox" class="viagem-escolha" data-i="${i}" checked><span class="flex-grow-1"><strong>#${esc(e.dav)} · ${esc(e.cliente)}</strong><small>${esc(e.endereco)}</small></span><strong>${esc(formatarMoeda(e.valor))}</strong></label>`).join('')}</div>`, confirmar('Confirmar inclusão'));
    const checks = [...modal.querySelectorAll('.viagem-escolha')], todos = el('viagem-todas'), btn = el('viagem-confirmar');
    function contar() { const n = checks.filter(x => x.checked).length; todos.checked = n === checks.length; todos.indeterminate = n > 0 && n < checks.length; btn.textContent = `Adicionar ${n} entrega(s)`; btn.disabled = !n || ocupado; }
    todos.onchange = () => { checks.forEach(x => x.checked = todos.checked); contar(); }; checks.forEach(x => x.onchange = contar); contar();
    btn.onclick = async () => { const sel = checks.filter(x => x.checked).map(x => lista[Number(x.dataset.i)]); if (!sel.length) return; if (await gravar(incluir, { id: v.motoboy, chave: v.chave, esperada: v, selecionadas: sel, stamp: timestampServidor(), now: GRSSLA.agora(), nomes: nomes(), eventKey: db.ref('viagens').push().key })) { fechar(); exibirToastConfirmacao('Entregas adicionadas. Horário da saída atualizado!'); } else contar(); };
  }
  function abrirRetorno(v) {
    const rows = entries(v.entregas).map(([k, m]) => { const e = lookup(k); const vinculada = e && e.viagem_atual_id === v.chave && String(e.motoboy) === String(v.motoboy) && H.tentativa(e) === m.tentativa; return { k, m, e, vinculada }; });
    abrir('Registrar retorno · ' + nomeMotoboy(v.motoboy), `<p class="text-muted small">Saída nº ${v.numero_saida} · ${esc(dt(v.timestamp_saida))}. Confirme o que aconteceu. Entregas já finalizadas individualmente serão preservadas. O horário registrado é o da confirmação, não necessariamente o da entrega ao cliente.</p><div class="grs-viagem-lista">${rows.map(({ m, e, vinculada }, i) => `<div class="grs-viagem-item grs-viagem-retorno"><div><strong>#${esc(m.dav)} · ${esc(e?.cliente || m.cliente)}</strong><small>${esc(vinculada ? e.status : 'Retirada da viagem')}</small></div>${vinculada && e.status === 'Na Rota' ? `<select aria-label="Resultado da DAV ${esc(m.dav)}" class="form-select form-select-sm viagem-resultado" data-i="${i}"><option value="Entregue" selected>Entregue</option><option value="Não Entregue">Não entregue</option><option value="Pendente">Voltar para pendente</option></select><input class="form-control form-control-sm viagem-motivo" data-i="${i}" placeholder="Motivo da não entrega" maxlength="500" hidden>` : ''}</div>`).join('')}</div>`, confirmar('Finalizar retorno'));
    const selects = [...modal.querySelectorAll('.viagem-resultado')], btn = el('viagem-confirmar');
    const motivo = s => modal.querySelector(`.viagem-motivo[data-i="${s.dataset.i}"]`);
    function atualizar() { selects.forEach(s => motivo(s).hidden = s.value !== 'Não Entregue'); btn.disabled = ocupado || selects.some(s => !s.value || (s.value === 'Não Entregue' && !motivo(s).value.trim())); }
    selects.forEach(s => { s.onchange = atualizar; motivo(s).oninput = atualizar; }); atualizar();
    btn.onclick = async () => { const decisoes = {}; rows.forEach(({ k, e, vinculada }, i) => { const s = selects.find(s => Number(s.dataset.i) === i); decisoes[k] = vinculada ? { status: e.status, resultado: s?.value, motivo: s ? motivo(s).value.trim() : '' } : { tipo: 'desvinculada' }; }); if (await gravar(retorno, { chave: v.chave, id: v.motoboy, decisoes, stamp: timestampServidor(), now: GRSSLA.agora(), nomes: nomes(), eventKey: db.ref('viagens').push().key })) { fechar(); exibirToastConfirmacao('Retorno registrado!'); } else atualizar(); };
  }
  function abrirCancelamento(v) {
    abrir('Cancelar saída · ' + nomeMotoboy(v.motoboy), `<p>Cancelar a saída nº ${esc(v.numero_saida)}?</p><p class="small text-muted">As entregas ainda vinculadas voltarão para pendente, com o prazo original e sem nova tentativa. As novas entregas já pendentes e as transferidas ou reenviadas não serão alteradas. A saída ficará no histórico como cancelada e não contará no Analytics.</p><p class="small text-danger">Use somente se o motoboy ainda não saiu. Se já houve entrega confirmada ou conferida, registre o retorno normal.</p>`, '<button type="button" class="btn btn-danger" id="viagem-confirmar">Cancelar saída e liberar entregas</button>');
    el('viagem-confirmar').onclick = async () => { if (await gravar(cancelar, { chave: v.chave, id: v.motoboy, stamp: timestampServidor(), now: GRSSLA.agora(), nomes: nomes(), eventKey: db.ref('viagens').push().key })) { fechar(); exibirToastConfirmacao('Saída cancelada. Entregas liberadas!'); } };
  }
  function abrirHistorico(id, data) {
    const vs = lista(dados, id, data), validas = vs.filter(v => v.status !== 'cancelada'), enc = validas.filter(v => v.status === 'encerrada' && ts(v.timestamp_retorno) && ts(v.timestamp_saida));
    abrir('Histórico de saídas · ' + nomeMotoboy(id), `<div class="d-flex align-items-center gap-2 flex-wrap mb-3"><label for="viagem-data">Data</label><input type="date" class="form-control form-control-sm" style="width:auto" id="viagem-data" value="${esc(data)}"></div><p class="small text-muted mb-2">A contagem inclui somente saídas registradas por esta ferramenta, não os despachos avulsos. Saídas canceladas aparecem abaixo, mas não contam nos totais.</p><div class="grs-viagem-resumo"><div><small>Saídas</small><strong>${validas.length}</strong></div><div><small>Entregas transportadas</small><strong>${validas.reduce((a, v) => a + entries(v.entregas).length, 0)}</strong></div><div><small>Tempo em viagens encerradas</small><strong>${esc(dur(enc.reduce((a, v) => a + v.timestamp_retorno - v.timestamp_saida, 0)))}</strong></div></div><div class="grs-viagem-lista mt-3">${vs.map((v, i) => `<button type="button" class="grs-viagem-item grs-viagem-link" data-viagem-i="${i}"><span class="flex-grow-1"><strong>Saída nº ${v.numero_saida} · ${v.status === 'aberta' ? 'Em andamento' : v.status === 'cancelada' ? 'Cancelada' : v.encerramento_automatico && !ts(v.timestamp_retorno) ? 'Encerrada automaticamente' : 'Encerrada'}</strong><small>${esc(hh(v.timestamp_saida))} → ${esc(hh(v.status === 'cancelada' ? v.timestamp_cancelamento : v.timestamp_retorno))} · ${entries(v.entregas).length} entregas</small></span><strong>${v.status === 'encerrada' && ts(v.timestamp_retorno) ? esc(dur(v.timestamp_retorno - v.timestamp_saida)) : 'Ver'}</strong></button>`).join('') || '<p class="text-muted">Nenhuma saída registrada nesta data.</p>'}</div>`);
    el('viagem-data').onchange = e => { if (e.target.value) abrirHistorico(id, e.target.value); }; modal.querySelectorAll('[data-viagem-i]').forEach(b => b.onclick = () => abrirDetalhe(vs[Number(b.dataset.viagemI)], data));
  }
  function abrirDetalhe(v, data) {
    abrir('Saída nº ' + v.numero_saida + ' · ' + nomeMotoboy(v.motoboy), `<p class="text-muted small">Saída: ${esc(dt(v.timestamp_saida))}<br>${v.status === 'cancelada' ? 'Cancelada em: ' + esc(dt(v.timestamp_cancelamento)) : (v.encerramento_automatico && !ts(v.timestamp_retorno) ? 'Encerramento automático: ' + esc(dt(v.encerramento_automatico)) + ' · Retorno não informado' : 'Retorno: ' + esc(dt(v.timestamp_retorno)))}</p><div class="grs-viagem-lista">${entries(v.entregas).map(([k, m]) => { const e = lookup(k), r = v.resultados?.[k]; return `<div class="grs-viagem-item"><span class="flex-grow-1"><strong>#${esc(m.dav)} · ${esc(m.cliente)}</strong><small>${esc(m.tentativa)}ª tentativa${r?.motivo ? ' · ' + esc(r.motivo) : ''}</small></span><span>${esc((r?.status || (e?.viagem_atual_id === v.chave ? e.status : 'Retirada da viagem')) + (r?.automatico ? ' (automático)' : ''))}</span></div>`; }).join('')}</div>${entries(v.correcoes).length ? `<h6 class="mt-3">Correções de horário</h6>${entries(v.correcoes).map(([, c]) => `<div class="small text-muted mb-2">${esc(dt(c.timestamp))} · ${esc(c.motivo)}<br>Saída: ${esc(dt(c.saida_anterior))} → ${esc(dt(c.saida_nova))}${c.retorno_novo ? `<br>Retorno: ${esc(dt(c.retorno_anterior))} → ${esc(dt(c.retorno_novo))}` : ''}</div>`).join('')}` : ''}`, `<button class="btn btn-sm btn-outline-secondary" id="viagem-voltar">Voltar ao histórico</button><button class="btn btn-sm btn-custom-primary" id="viagem-corrigir" ${online() && v.status !== 'cancelada' ? '' : 'disabled'}>Corrigir horários</button>`);
    el('viagem-voltar').onclick = () => abrirHistorico(v.motoboy, data); el('viagem-corrigir').onclick = () => abrirCorrecao(v, data);
  }
  function abrirCorrecao(v, data) {
    abrir('Corrigir horários da saída nº ' + v.numero_saida, `<p class="text-muted small">A correção vale apenas para os horários da viagem. Os horários individuais das entregas e seus prazos não são alterados. A data original da saída é mantida.</p><label for="viagem-saida-edit">Saída</label><input type="datetime-local" class="form-control mb-3" id="viagem-saida-edit" value="${esc(local(v.timestamp_saida))}">${v.status === 'encerrada' ? `<label for="viagem-retorno-edit">Retorno</label><input type="datetime-local" class="form-control mb-3" id="viagem-retorno-edit" value="${esc(local(v.timestamp_retorno))}">` : ''}<label for="viagem-correcao-motivo">Motivo da correção</label><textarea class="form-control" id="viagem-correcao-motivo" rows="2" maxlength="500"></textarea>`, confirmar('Salvar correção'));
    el('viagem-confirmar').onclick = async () => { const s = el('viagem-saida-edit').value, f = el('viagem-retorno-edit')?.value, saida = s === local(v.timestamp_saida) ? v.timestamp_saida : parseLocal(s), fim = f === local(v.timestamp_retorno) ? v.timestamp_retorno : parseLocal(f || ''); if (await gravar(corrigir, { chave: v.chave, esperada: v, saida, fim, motivo: el('viagem-correcao-motivo').value, stamp: timestampServidor(), now: GRSSLA.agora(), eventKey: db.ref('viagens').push().key })) { abrirHistorico(v.motoboy, data); exibirToastConfirmacao('Horários corrigidos!'); } };
  }
  function iniciar() { db.ref('.info/connected').on('value', () => setTimeout(renderizar, 0)); db.ref('viagens').on('value', s => { dados = s.val() || {}; pronto = true; falha = false; renderizar(); }, e => { console.error(e); pronto = false; falha = true; renderizar(); }); setInterval(renderizar, 15000); }
  let fechandoAntigas = false;
  async function encerrarAntigas() {
    if (!pronto || ocupado || fechandoAntigas || !online() || !entries(dados).some(([, v]) => antiga(v, GRSSLA.agora()))) return;
    fechandoAntigas = true;
    try { const r = await transacionar(db.ref(), encerrarAntigasModelo, { stamp: timestampServidor(), now: GRSSLA.agora(), nomes: nomes(), eventKey: db.ref('viagens').push().key }); if (!r.ok) console.warn('[GRS] Fechamento de viagens:', r.erro); }
    catch (e) { console.error('[GRS] Não foi possível fechar viagens antigas:', e); }
    finally { fechandoAntigas = false; }
  }
  const bloqueiaEncerramento = e => !!e.viagem_atual_id && (!pronto || dados[e.viagem_atual_id]?.status === 'aberta');
  root.GRSViagens = { iniciar, renderizar, encerrarAntigas, bloqueiaEncerramento };
})(typeof window !== 'undefined' ? window : globalThis);
