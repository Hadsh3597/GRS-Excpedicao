/* Pausas de almoço compartilhadas. O status original da entrega nunca é sobrescrito. */
(function (root) {
  'use strict';
  let dados = {}, pronto = false, erro = false;
  const ts = v => typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
  const ativa = id => { if (!pronto) return false; const d = dados[String(id)]; return !!(d?.ativa && ts(d.intervalos?.[d.ativa]?.inicio) && !ts(d.intervalos[d.ativa].fim)); };
  const inicioAtivo = id => ativa(id) ? dados[String(id)].intervalos[dados[String(id)].ativa].inicio : null;
  const pausada = e => e.status === 'Na Rota' && ativa(e.motoboy);
  function carregar(v) { dados = v && typeof v === 'object' ? v : {}; pronto = true; erro = false; }
  function falhou() { pronto = false; erro = true; }
  // Transação no nó do entregador, com pré-condição para cliques concorrentes.
  function mudar(atual, esperada, chave, stamp) {
    const d = atual || {}, ativaAgora = d.ativa || null;
    if (ativaAgora !== (esperada || null)) return;
    const intervalos = { ...(d.intervalos || {}) };
    if (ativaAgora) { if (!intervalos[ativaAgora] || intervalos[ativaAgora].fim) return; intervalos[ativaAgora] = { ...intervalos[ativaAgora], fim: stamp }; return { intervalos }; }
    if (!chave || intervalos[chave]) return;
    intervalos[chave] = { inicio: stamp }; return { ativa: chave, intervalos };
  }
  const chaveAtiva = id => dados[String(id)]?.ativa || null;
  // Reconstrói somente os intervalos em rota, por tentativa e entregador.
  // A espera pendente (inclusive após reenvio ou correção) nunca desconta almoço.
  function janelas(e, fim) {
    const historico = root.GRSHistorico.eventos(e);
    const substituidos = new Set(historico.filter(v => v.tipo === 'viagem_saida_atualizada' && ts(v.timestamp) && v.despacho_substituido).map(v => v.despacho_substituido));
    const eventos = historico.filter(v => ts(v.timestamp) && !substituidos.has(v.chave)).sort((a, b) => a.timestamp - b.timestamp || String(a.chave || '').localeCompare(String(b.chave || '')));
    const inicio = root.GRSHistorico.inicioOriginal(e); if (!inicio || fim <= inicio) return [];
    const atrib = eventos.find(v => v.tipo === 'atribuicao' && v.motoboy), troca = eventos.find(v => v.tipo === 'troca' && v.anterior);
    let id = String(atrib?.motoboy || troca?.anterior || e.motoboy), emRota = false, desde = inicio, tentativa = 1;
    const out = [];
    function fechar(t) { if (emRota && t > desde) out.push({ id, inicio: desde, fim: t, tentativa }); desde = t; }
    for (const v of eventos) {
      const t = v.timestamp; if (t < inicio || t > fim) continue;
      if (v.tipo === 'reenvio') { fechar(t); emRota = false; id = String(v.motoboy || id); tentativa = root.GRSHistorico.tentativa(v); }
      else if (['despacho', 'viagem_saida_atualizada'].includes(v.tipo)) { fechar(t); id = String(v.motoboy || id); tentativa = root.GRSHistorico.tentativa(v); emRota = true; }
      else if (['atribuicao', 'troca'].includes(v.tipo) && v.motoboy && String(v.motoboy) !== id) { fechar(t); id = String(v.motoboy); }
      else if (['entregue', 'nao_entregue'].includes(v.tipo)) { fechar(t); emRota = false; }
      else if (v.tipo === 'correcao' && ['Na Rota', 'Pendente'].includes(v.novo)) { fechar(t); emRota = v.novo === 'Na Rota'; }
    }
    fechar(fim); return out;
  }
  function trechos(e, inicio, fim) {
    if (!pronto) return [];
    if (!Number.isFinite(inicio) || !Number.isFinite(fim) || fim <= inicio) return [];
    const out = [];
    for (const j of janelas(e, fim)) {
      const d = dados[j.id]; for (const [key, v] of Object.entries(d?.intervalos || {})) {
        const a = ts(v?.inicio), b = ts(v?.fim) || (d.ativa === key ? fim : null); if (!a || !b || b < a) continue;
        const x = Math.max(inicio, j.inicio, a), y = Math.min(fim, j.fim, b);
        if (y > x) out.push({ inicio: x, fim: y, id: j.id, tentativa: j.tentativa, aberto: !ts(v.fim) && y === fim && pausada(e) });
      }
    }
    return out.sort((a, b) => a.inicio - b.inicio);
  }
  function descontar(e, inicio, fim) { let total = 0, ultimo = inicio; for (const v of trechos(e, inicio, fim)) { total += Math.max(0, v.fim - Math.max(v.inicio, ultimo)); ultimo = Math.max(ultimo, v.fim); } return total; }
  root.GRSAlmoco = { carregar, falhou, pronto: () => pronto, erro: () => erro, ativa, inicioAtivo, pausada, chaveAtiva, mudar, trechos, descontar };
})(typeof window !== 'undefined' ? window : globalThis);
