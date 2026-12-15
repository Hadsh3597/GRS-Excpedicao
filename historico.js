/* GRS - histórico e transições de entregas. Compartilhado entre expedição e painéis externos. */
(function (root) {
  'use strict';
  const ts = v => typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
  const terminal = e => ['Entregue', 'Não Entregue'].includes(e.status);
  const tentativa = e => Math.max(1, Math.floor(Number(e?.tentativa) || 1));
  const ordem = e => ts(e.timestamp_reenvio) || ts(e.timestamp_entrada) || Number(e.id) || 0;
  const ordenar = (a, b) => ordem(b) - ordem(a);
  const dataISO = n => ts(n) ? new Date(n - 10800000).toISOString().slice(0, 10) : '';
  const hora = n => ts(n) ? new Date(n).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }) : '';
  const dataOperacao = (e, fallback = '') => e.data_retomada || dataISO(e.timestamp_reenvio) || fallback || e.data_lancamento || '';
  // Compatibilidade com retornos antigos: só inferir pendência quando o último
  // movimento da tentativa foi um retorno/correção para pendente.
  function pendenciaProtegida(e) {
    if (e?.status !== 'Pendente') return false;
    if (e.retorno_pendente) return true;
    if (e.retorno_pendente === false) return false;
    const ev = eventos(e).filter(v => tentativa(v) === tentativa(e));
    const ultimo = [...ev].reverse().find(v => ['retorno_viagem', 'despacho', 'correcao', 'reenvio', 'viagem_cancelada', 'viagem_saida_atualizada', 'entregue', 'nao_entregue'].includes(v.tipo));
    return (ultimo?.tipo === 'correcao' && ultimo.novo === 'Pendente' && !ev.some(v => v.tipo === 'viagem_cancelada' && v.timestamp === ultimo.timestamp)) || (ultimo?.tipo === 'retorno_viagem' && ev.some(v => v.tipo === 'correcao' && v.novo === 'Pendente'));
  }
  // Separar a fila de retornadas da proteção operacional na virada do dia.
  // Registros antigos usavam retorno_pendente também para a correção manual.
  function retornoPendente(e) {
    if (!pendenciaProtegida(e)) return false;
    const ev = eventos(e).filter(v => tentativa(v) === tentativa(e));
    for (let i = ev.length - 1; i >= 0; i--) {
      const v = ev[i];
      if (v.tipo === 'retorno_viagem') return true;
      if (v.tipo !== 'correcao' || v.novo !== 'Pendente') continue;
      if (v.origem === 'manual') return false;
      if (v.origem === 'retorno_viagem') return true;
      if (v.origem === 'cancelamento' || ev.some(x => x.tipo === 'viagem_cancelada' && x.timestamp === v.timestamp)) continue;
      return ev.some(x => x.tipo === 'retorno_viagem' && x.timestamp === v.timestamp);
    }
    // Sem histórico suficiente, conservar a classificação antiga.
    return true;
  }
  function retornada(e) { return retornoPendente(e) || (e?.status === 'Não Entregue' && !e.retorno_resolvido); }
  function retornoOrdem(e) { return ts(e.retorno_pendente) || ts(e.retorno_falha) || ts(e.timestamp_conclusao) || ts([...eventos(e)].reverse().find(v => v.tipo === 'retorno_viagem')?.timestamp) || ordem(e); }
  function ordenarOperacao(a, b) { return Number(retornada(b)) - Number(retornada(a)) || (retornada(a) && retornada(b) ? retornoOrdem(b) - retornoOrdem(a) : ordenar(a, b)); }
  function visivelNaData(e, data, hoje, original) { return !data || dataOperacao(e, original) === data || (data === hoje && (pendenciaProtegida(e) || (e.status === 'Não Entregue' && !!e.retorno_falha && !e.retorno_resolvido))); }

  // A data da tentativa atual é determinante; dados ausentes ou inválidos não
  // são encerrados. Uma correção manual posterior é respeitada nesta tentativa.
  function dataTentativaEncerramento(e) {
    if (!e) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(e.data_retomada || '')) return e.data_retomada;
    if (ts(e.timestamp_reenvio)) return dataISO(e.timestamp_reenvio);
    if (tentativa(e) > 1 || e.timestamp_reenvio) return '';
    let d = String(e.data_lancamento || e.dataLancamento || e.data || '').trim();
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(d)) d = d.split('/').reverse().join('-');
    else if (/^\d{4}-\d{2}-\d{2}T/.test(d)) d = d.slice(0, 10);
    if (!d) d = dataISO(ts(e.timestamp_entrada) || (Number(e.id) > 100000000000 && Number(e.id) < 8640000000000000 ? Number(e.id) : null));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return '';
    const n = Date.parse(d + 'T00:00:00-03:00');
    return Number.isFinite(n) && dataISO(n) === d ? d : '';
  }
  function podeEncerrarAutomaticamente(e, agora) {
    if (!e || !['Pendente', 'Na Rota'].includes(e.status) || !ts(agora)) return false;
    if (pendenciaProtegida(e) || Number(e.encerramento_automatico?.tentativa) === tentativa(e)) return false;
    const inicio = ts(e.timestamp_reenvio) || ts(e.timestamp_entrada);
    if (inicio && inicio > agora) return false;
    // Se o cadastro tem um timestamp de hoje, não confiar numa data divergente antiga.
    if (!ts(e.timestamp_reenvio) && inicio && dataISO(inicio) >= dataISO(agora)) return false;
    const d = dataTentativaEncerramento(e);
    return Boolean(d && d < dataISO(agora));
  }
  const importada = e => e.importada_excel === true || /^importado de excel$/i.test(String(e.observacoes || '').trim());
  function legado(e, campo) {
    if (importada(e)) return null;
    const d = String(e.data_lancamento || ''), h = String(e[campo] || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(h)) return null;
    const n = Date.parse(`${d}T${h}:00-03:00`); return Number.isFinite(n) && dataISO(n) === d ? n : null;
  }
  const inicioOriginal = e => ts(e.timestamp_entrada) || legado(e, 'hora_entrada');
  function eventosLegados(e) {
    if (importada(e)) return [];
    const out = [], inicio = inicioOriginal(e), rota = ts(e.timestamp_rota) || legado(e, 'hora_na_rota'), fim = ts(e.timestamp_conclusao) || legado(e, 'hora_conclusao');
    const add = (tipo, n, real, extra = {}) => out.push({ tipo, tentativa: tentativa(e), ...extra, ...(n ? { timestamp: n } : {}), legado: true, estimado: !real });
    if (inicio) add('cadastro', inicio, ts(e.timestamp_entrada));
    if (rota && (!inicio || rota >= inicio)) add('despacho', rota, ts(e.timestamp_rota));
    if (terminal(e)) add(e.status === 'Entregue' ? 'entregue' : 'nao_entregue', fim && (!rota || fim >= rota) && (!inicio || fim >= inicio) ? fim : null, ts(e.timestamp_conclusao), { ...(e.motivo_nao_entrega ? { motivo: String(e.motivo_nao_entrega) } : {}) });
    // Não deduzir o entregador inicial nem horários de conferência que não foram registrados.
    return out;
  }
  function eventos(e) {
    const h = e.historico;
    if (h && typeof h === 'object' && Object.keys(h).length) return Object.entries(h).filter(([, v]) => v && typeof v === 'object').map(([chave, v]) => ({ ...v, chave })).sort((a, b) => tentativa(a) - tentativa(b) || (a.legado && b.legado ? a.chave.localeCompare(b.chave) : a.legado !== b.legado ? (a.legado ? -1 : 1) : (ts(a.timestamp) ?? -1) - (ts(b.timestamp) ?? -1)) || a.chave.localeCompare(b.chave));
    return eventosLegados(e);
  }
  function registrar(e, key, stamp, lista) {
    const h = { ...(e.historico || {}) };
    if (!Object.keys(h).length) eventosLegados(e).forEach((v, i) => { h[`legado_${String(i).padStart(3, '0')}`] = v; });
    lista.forEach((v, i) => { h[`${key}_${String(i).padStart(3, '0')}`] = { ...v, timestamp: stamp }; });
    return h;
  }
  function novo(e, key, stamp, nome) {
    return { ...e, tentativa: 1, historico: { [`${key}_000`]: { tipo: 'cadastro', timestamp: stamp, tentativa: 1, vendedor: String(e.vendedor || '') }, [`${key}_001`]: { tipo: 'atribuicao', timestamp: stamp, tentativa: 1, motoboy: String(e.motoboy || ''), nome: String(nome || '') } } };
  }
  const camposEdicao = { cliente: 'Cliente', endereco: 'Endereço', vendedor: 'Vendedor', valor: 'Valor', pagamento: 'Pagamento', observacoes: 'Observações' };
  const conferida = e => Boolean(e.conferida) || String(e.status_conferencia || '').toLowerCase() === 'conferida';
  const textoCampo = (e, k) => String(e?.[k] ?? '').trim();
  function prepararEdicao(e, dados) {
    if (!dados || typeof dados !== 'object') return { erro: 'Dados de edição inválidos.' };
    const cambios = {};
    for (const k of Object.keys(camposEdicao)) {
      if (!Object.prototype.hasOwnProperty.call(dados, k)) continue;
      if (typeof dados[k] !== 'string') return { erro: 'Dados de edição inválidos.' };
      let novo = dados[k].trim(), anterior = textoCampo(e, k);
      if (k === 'valor') {
        if (!/^\d+(?:[.,]\d{1,2})?$/.test(novo) || !Number.isFinite(Number(novo.replace(',', '.')))) return { erro: 'Informe um valor válido, não negativo, com até duas casas decimais.' };
        novo = Number(novo.replace(',', '.')).toFixed(2);
        if (anterior && Number(anterior.replace(',', '.')) === Number(novo)) continue;
      } else if (novo === anterior) continue;
      if (['cliente', 'endereco', 'vendedor', 'pagamento'].includes(k) && !novo) return { erro: `Preencha ${camposEdicao[k].toLowerCase()}.` };
      if (novo.length > (k === 'observacoes' ? 2000 : 500)) return { erro: `${camposEdicao[k]} excede o limite de caracteres.` };
      if (k === 'pagamento' && !['Dinheiro', 'Cartão', 'PIX', 'Marcado', 'Pago / Faturado'].includes(novo)) return { erro: 'Selecione uma forma de pagamento válida.' };
      if (conferida(e) && ['valor', 'pagamento'].includes(k)) return { erro: 'Reabra a conferência antes de alterar valor ou pagamento.' };
      cambios[k] = { anterior, novo };
    }
    return { cambios };
  }
  // Uma transação no nó da entrega conserva o status e seus eventos juntos.
  // A expectativa impede cliques antigos de finalizar ou reenviar uma tentativa diferente.
  function mudar(atual, esperado, acao, opts, key, stamp, agora) {
    if (!atual || !esperado || String(atual.id) !== String(esperado.id) || tentativa(atual) !== tentativa(esperado) || atual.status !== esperado.status || String(atual.motoboy) !== String(esperado.motoboy) || Boolean(atual.conferida) !== Boolean(esperado.conferida)) return;
    const n = tentativa(atual), d = { ...atual }, l = [];
    const add = (tipo, extra = {}, t = n) => l.push({ tipo, tentativa: t, ...extra });
    const nomes = opts.nomes || {};
    const motorista = id => ({ motoboy: String(id || ''), nome: String(nomes[String(id)] || '') });
    const limparFim = () => { d.hora_conclusao = ''; delete d.timestamp_conclusao; delete d.confirmacao_no_retorno; d.motivo_nao_entrega = ''; };
    const limparRota = () => { d.hora_na_rota = ''; delete d.timestamp_rota; };
    if (acao === 'despacho' && atual.status === 'Pendente') {
      if (pendenciaProtegida(atual)) d.data_retomada = dataISO(agora); delete d.viagem_atual_id; delete d.retorno_pendente; delete d.retorno_falha; delete d.retorno_resolvido;
      d.status = 'Na Rota'; d.hora_na_rota = hora(agora); d.timestamp_rota = stamp; add('despacho', { ...motorista(d.motoboy), ...(opts.viagem ? { viagem_id: opts.viagem.id, numero_saida: opts.viagem.numero } : {}) });
    } else if ((acao === 'entregue' || acao === 'nao_entregue') && atual.status === 'Na Rota') {
      if (acao === 'nao_entregue' && !String(opts.motivo || '').trim()) return;
      delete d.retorno_pendente; delete d.retorno_resolvido; if (acao === 'nao_entregue') d.retorno_falha = stamp; else delete d.retorno_falha;
      d.status = acao === 'entregue' ? 'Entregue' : 'Não Entregue'; d.hora_conclusao = hora(agora); d.timestamp_conclusao = stamp; if (opts.retorno) d.confirmacao_no_retorno = true; else delete d.confirmacao_no_retorno; d.motivo_nao_entrega = acao === 'nao_entregue' ? String(opts.motivo).trim() : ''; add(acao, { ...motorista(d.motoboy), ...(d.motivo_nao_entrega ? { motivo: d.motivo_nao_entrega } : {}), ...(opts.retorno ? { confirmacao_retorno: true, viagem_id: opts.retorno.id, numero_saida: opts.retorno.numero } : {}) });
    } else if (acao === 'encerramento_automatico' && String(atual.viagem_atual_id || '') === String(esperado.viagem_atual_id || '') && podeEncerrarAutomaticamente(atual, agora)) {
      const observacao = 'Marcada como entregue automaticamente por ser de um dia anterior. Entrega não confirmada.';
      d.status = 'Entregue'; limparFim(); delete d.viagem_atual_id;
      d.encerramento_automatico = { tentativa: n, timestamp: stamp, data_operacao: dataTentativaEncerramento(atual) };
      if (importada(atual)) d.importada_excel = true;
      const obs = String(atual.observacoes || '');
      d.observacoes = obs.includes(observacao) ? obs : [obs, observacao].filter(Boolean).join('\n');
      add('entregue', { ...motorista(d.motoboy), automatico: true, observacao, anterior: atual.status });
    } else if (acao === 'voltar' && atual.status !== 'Pendente') {
      d.status = terminal(atual) ? 'Na Rota' : 'Pendente'; limparFim(); delete d.retorno_falha; delete d.retorno_resolvido; if (d.status === 'Pendente') { limparRota(); delete d.viagem_atual_id; if (!opts.cancelamento) d.retorno_pendente = stamp; } add('correcao', { anterior: atual.status, novo: d.status, origem: opts.retorno ? 'retorno_viagem' : opts.cancelamento ? 'cancelamento' : 'manual' });
    } else if (acao === 'troca' && atual.status !== 'Entregue' && String(opts.motoboy) !== String(atual.motoboy)) {
      if (!['1', '2', '3', '4'].includes(String(opts.motoboy))) return;
      d.motoboy = String(opts.motoboy); delete d.viagem_atual_id; add('troca', { anterior: String(atual.motoboy), nome_anterior: String(nomes[String(atual.motoboy)] || ''), ...motorista(d.motoboy) });
    } else if (acao === 'conferencia' && Boolean(atual.conferida) !== Boolean(opts.status)) {
      d.conferida = Boolean(opts.status); d.status_conferencia = d.conferida ? 'Conferida' : 'Em Aberto'; add(d.conferida ? 'conferencia' : 'estorno');
    } else if (acao === 'edicao') {
      // Não sobrescrever dados modificados em outra sessão enquanto o formulário estava aberto.
      if (Object.keys(camposEdicao).some(k => textoCampo(atual, k) !== textoCampo(esperado, k)) || conferida(atual) !== conferida(esperado)) return;
      const { erro, cambios } = prepararEdicao(atual, opts.dados);
      if (erro || !Object.keys(cambios).length) return;
      if (importada(atual)) d.importada_excel = true;
      for (const [k, v] of Object.entries(cambios)) d[k] = v.novo;
      add('edicao', { alteracoes: cambios });
    } else if (acao === 'resolver_retorno' && atual.status === 'Não Entregue' && !atual.retorno_resolvido) {
      d.retorno_resolvido = stamp; add('retorno_resolvido');
    } else if (acao === 'reenvio' && atual.status === 'Não Entregue') {
      if (!['1', '2', '3', '4'].includes(String(opts.motoboy))) return;
      delete d.viagem_atual_id; delete d.retorno_pendente; delete d.retorno_falha; delete d.retorno_resolvido; delete d.data_retomada; d.tentativa = n + 1; d.timestamp_reenvio = stamp; d.hora_reenvio = hora(agora); d.status = 'Pendente'; d.motoboy = String(opts.motoboy); limparRota(); limparFim();
      add('reenvio', motorista(d.motoboy), n + 1);
      if (String(atual.motoboy) !== d.motoboy) add('troca', { anterior: String(atual.motoboy), nome_anterior: String(nomes[String(atual.motoboy)] || ''), ...motorista(d.motoboy) }, n + 1);
      if (atual.conferida || atual.status_conferencia === 'Conferida') { d.conferida = false; d.status_conferencia = 'Em Aberto'; add('estorno', { motivo: 'Nova tentativa de entrega' }, n + 1); }
    } else return;
    if (!atual.historico || !Object.keys(atual.historico).length) d.historico_parcial = true;
    d.historico = registrar(atual, key, stamp, l); return d;
  }
  function anotar(e, key, stamp, evento) { return { ...e, historico: registrar(e, key, stamp, [{ ...evento, tentativa: tentativa(e) }]), ...(!e.historico || !Object.keys(e.historico).length ? { historico_parcial: true } : {}) }; }
  root.GRSHistorico = { pendenciaProtegida, retornoPendente, retornada, retornoOrdem, ordenarOperacao, visivelNaData, podeEncerrarAutomaticamente, anotar, tentativa, ordenar, dataOperacao, hora, inicioOriginal, eventos, novo, mudar, prepararEdicao, camposEdicao, conferida };
})(typeof window !== 'undefined' ? window : globalThis);
