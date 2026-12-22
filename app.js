"use strict";

/* FIREBASE */
const firebaseConfig = {
  apiKey: "AIzaSyCVNEMoCrzed5Pn6leILGJd-hgNAbWyo2E",
  authDomain: "sistema-de-entregas-89bab.firebaseapp.com",
  databaseURL: "https://sistema-de-entregas-89bab-default-rtdb.firebaseio.com",
  projectId: "sistema-de-entregas-89bab",
  storageBucket: "sistema-de-entregas-89bab.firebasestorage.app",
  messagingSenderId: "383878275976",
  appId: "1:383878275976:web:4f2d952e2af82ff0c1503d",
  measurementId: "G-30BH511H4Y"
};

if (typeof firebase === "undefined") throw new Error("Firebase não carregado.");
if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);

const db = firebase.database();
const dbRefEntregas = db.ref("entregas");
const dbRefAvisos = db.ref("avisos");
const dbRefOcorrencias = db.ref("ocorrencias");
const dbRefDavsAbertas = db.ref("davs_abertas");
const dbRefMotos = db.ref("motos");
const dbRefMotoLancamentos = db.ref("moto_lancamentos");
const dbRefConfigMotoboys = db.ref("configuracoes/motoboys");
const dbRefConfigSLA = db.ref("configuracoes/sla");
let configSLA = GRSSLA.config();
let relogioSincronizado = false, leituraEntregasValida = false;
const timestampServidor = () => firebase.database.ServerValue.TIMESTAMP;

function preencherConfigSLA() {
  elemento("sla-ativo").checked = configSLA.ativo;
  elemento("sla-ideal").value = configSLA.ideal;
  elemento("sla-maximo").value = configSLA.maximo;
  elemento("sla-alerta").value = configSLA.alerta;
}
window.salvarConfigSLA = async function() {
  const c = {ativo:elemento("sla-ativo").checked,ideal:Number(valorElemento("sla-ideal")),maximo:Number(valorElemento("sla-maximo")),alerta:Number(valorElemento("sla-alerta"))};
  const aviso = elemento("sla-config-status");
  if (!GRSSLA.validarConfig(c)) { aviso.textContent = "Informe prazos inteiros válidos: ideal menor que máximo; alerta entre 1 e a diferença entre ambos."; return; }
  const btn = elemento("sla-salvar"); btn.disabled = true;
  try { await dbRefConfigSLA.set(c); aviso.textContent = "Configuração salva. Válida para novas entregas."; }
  catch (erro) { aviso.textContent = "Não foi possível salvar: " + erro.message; }
  finally { btn.disabled = false; }
};
function iniciarSLA() {
  db.ref(".info/serverTimeOffset").on("value",snap=>{const v=snap.val(); if(typeof v==="number"&&Number.isFinite(v)){GRSSLA.ajustarRelogio(v);relogioSincronizado=true;}},erro=>{relogioSincronizado=false;console.error(erro);});
  dbRefConfigSLA.on("value",snap=>{
    configSLA=GRSSLA.config(snap.val());
    elemento("sla-config-status").textContent="Configuração sincronizada. Alterações valem apenas para novas entregas.";
    if (!elemento("modalConfiguracoes").classList.contains("show")) preencherConfigSLA();
  },erro=>{ console.error(erro);elemento("sla-config-status").textContent="Configuração indisponível. O sistema usa o último valor recebido ou o padrão 90/120 min."; });
  elemento("modalConfiguracoes").addEventListener("show.bs.modal",preencherConfigSLA);
  preencherConfigSLA();
  setInterval(GRSSLA.atualizarModal,15000);
}
function abrirDetalhesEntrega(e) {
  GRSSLA.abrir(e,key=>window.entregasGlobais.find(x=>String(x.firebaseKey||x.id)===key),{
    motoboy:nomeMotoboy,moeda:formatarMoeda,data:x=>formatarDataCompleta(obterDataEntregaISO(x)),
    editar:async (original,dados)=>{
      if(!GRSControle.conectado())return {erro:'Sem conexão. Aguarde a reconexão e tente novamente.'};
      const validacao=GRSHistorico.prepararEdicao(original,dados);
      if(validacao.erro)return {erro:validacao.erro};
      if(!Object.keys(validacao.cambios).length)return {semAlteracao:true};
      if(!await atualizarEntrega(original.id,'edicao',{dados},original,true))return {erro:'Não foi possível salvar. A entrega pode ter sido alterada em outra tela ou a gravação foi recusada. Confira os dados antes de tentar novamente.'};
      exibirToastConfirmacao('✅ Entrega atualizada!');return {ok:true};
    }
  });
  prepararOcorrenciaEntrega(String(e.firebaseKey||e.id));
}

function dadosOcorrenciaEntrega(chave) {
  const e=window.entregasGlobais.find(x=>String(x.firebaseKey||x.id)===chave);
  if(!e) return null;
  const dados={};
  for(const campo of ['dav','cliente','vendedor','motoboy','endereco']){
    dados[campo]=String(e[campo]??'').trim();
    if(!dados[campo])return null;
  }
  dados.motoboyNome=nomeMotoboy(dados.motoboy);
  return dados;
}

function prepararOcorrenciaEntrega(chave){
  const modal=elemento('modalDetalhesEntrega'), rodape=modal?.querySelector('.modal-footer');
  if(!rodape)return;
  modal.dataset.ocorrenciaChave=chave;
  if(rodape.querySelector('#grs-criar-ocorrencia'))return;
  const fechar=rodape.querySelector('[data-bs-dismiss="modal"]');
  const corpo=modal.querySelector('#grs-detalhes-corpo'), abas=modal.querySelector('.grs-detalhes-tabs');
  if(!fechar||!corpo||!abas)return;
  const criar=document.createElement('button');
  criar.id='grs-criar-ocorrencia';criar.type='button';criar.className='btn btn-sm btn-custom-primary';
  criar.textContent='Criar ocorrência';rodape.insertBefore(criar,fechar);
  const painel=document.createElement('div');painel.className='modal-body';painel.hidden=true;
  painel.innerHTML=`<h6 class="fw-bold">Criar ocorrência</h6>
    <div class="grs-info-item mb-3" style="white-space:pre-line;overflow-wrap:anywhere"></div>
    <label for="grs-oc-motivo" class="form-label fw-bold">Motivo da ocorrência</label>
    <textarea id="grs-oc-motivo" required class="form-control" rows="4"></textarea>
    <div class="small mt-2 text-danger" role="alert"></div>`;
  rodape.before(painel);
  const motivo=painel.querySelector('textarea'),erro=painel.querySelector('[role="alert"]');
  const cancelar=document.createElement('button'),salvar=document.createElement('button');
  cancelar.type=salvar.type='button';
  cancelar.className='btn btn-sm btn-outline-secondary';cancelar.textContent='Cancelar';
  salvar.className='btn btn-sm btn-custom-primary';salvar.textContent='Salvar ocorrência';
  cancelar.hidden=salvar.hidden=true;rodape.append(cancelar,salvar);
  let dados=null,gravando=false;
  function alternar(aberto){
    painel.hidden=cancelar.hidden=salvar.hidden=!aberto;
    corpo.hidden=abas.hidden=criar.hidden=fechar.hidden=aberto;
    erro.textContent='';motivo.value='';
    if(!aberto)dados=null;
  }
  function carregar(){
    dados=dadosOcorrenciaEntrega(modal.dataset.ocorrenciaChave);
    painel.querySelector('.grs-info-item').textContent=dados?
      'DAV #'+dados.dav+' · '+dados.cliente+'\nVendedor: '+dados.vendedor+' · Motoboy: '+dados.motoboyNome+'\n'+dados.endereco:
      'Entrega indisponível ou com dados incompletos.';
    salvar.disabled=!dados;
  }
  criar.onclick=()=>{
    if(gravando)return;
    alternar(true);carregar();motivo.focus();
  };
  cancelar.onclick=()=>{if(!gravando){alternar(false);criar.focus();}};
  modal.addEventListener('hide.bs.modal',ev=>{if(gravando)ev.preventDefault();});
  modal.addEventListener('hidden.bs.modal',()=>alternar(false));
  salvar.onclick=async()=>{
    if(gravando||!dados)return;
    const texto=motivo.value.trim();
    if(!texto){erro.textContent='Informe o motivo da ocorrência.';motivo.focus();return;}
    if(!GRSControle.conectado()){erro.textContent='Sem conexão. Tente novamente quando voltar.';return;}
    if(JSON.stringify(dados)!==JSON.stringify(dadosOcorrenciaEntrega(modal.dataset.ocorrenciaChave))){
      carregar();erro.textContent='A entrega mudou. Confira os dados antes de salvar.';return;
    }
    gravando=salvar.disabled=cancelar.disabled=motivo.disabled=true;
    salvar.textContent='Salvando…';erro.textContent='';
    try{
      await dbRefOcorrencias.push().set({...dados,motivo:texto,id:Date.now(),data:hojeISO(),criado_em:new Date().toISOString()});
    }catch(e){
      erro.textContent='Não foi possível salvar. Confira a conexão e tente novamente.';return;
    }finally{
      gravando=salvar.disabled=cancelar.disabled=motivo.disabled=false;
      salvar.textContent='Salvar ocorrência';
    }
    const dav=dados.dav;
    alternar(false);criar.focus();
    exibirToastConfirmacao('✅ Ocorrência da DAV #'+dav+' registrada!');
  };
}

window.entregasGlobais = [];
window.avisosGlobais = [];
window.ocorrenciasGlobais = [];
window.davsAbertasGlobais = [];
window.motoLancamentosGlobais = [];

let motos = [];
let carregouEntregas = false;
let carregouAvisos = false;
let carregouOcorrencias = false;
let carregouDavsAbertas = false;
let carregouMotos = false;
let carregouLancamentos = false;
let carregouNomesMotoboys = false;
let indiceConferencia = 0;
let historicoConferidos = [];
let filaAvisos = [];
let avisosExibidos = new Set();
let modalAvisoInstance = null;
let avisoAlertaFase = "fechado";
let avisoFecharAoAbrir = false;
let avisoEnterPressionado = false;

const NOMES_MOTOBOYS_PADRAO = {
  "1": { nome: "Wellington", cor: "#198754" },
  "2": { nome: "Rogerio", cor: "#0d6efd" },
  "3": { nome: "Giovane", cor: "#ffc107" },
  "4": { nome: "Djavan", cor: "#dc3545" }
};

let nomesMotoboys = JSON.parse(JSON.stringify(NOMES_MOTOBOYS_PADRAO));

/* UTILIDADES */
const elemento = id => document.getElementById(id);
const valorElemento = (id, padrao = "") => elemento(id)?.value ?? padrao;
const idsIguais = (a, b) => String(a) === String(b);

function numeroSeguro(valor, padrao = 0) {
  if (valor === null || valor === undefined || valor === "") return padrao;
  const n = Number(String(valor).replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : padrao;
}

function escaparHTML(valor) {
  return String(valor ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

function textoSeguro(valor, padrao = "-") {
  return valor === null || valor === undefined || valor === "" ? padrao : String(valor);
}

function normalizarTexto(texto) {
  return String(texto || "").toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").trim();
}

function hojeISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}

function getHoraAtual() {
  return new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function formatarMoeda(valor) {
  return GRSPerformance.moeda.format(numeroSeguro(valor));
}

function formatarDataCompleta(data) {
  const s = String(data || "").substring(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [a,m,d] = s.split("-");
    return `${d}/${m}/${a}`;
  }
  return s || "-";
}

function obterDataEntregaISO(entrega) {
  const data = String(entrega?.data_lancamento || entrega?.dataLancamento || entrega?.data || "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(data)) return data.substring(0,10);
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(data)) {
    const [d,m,a] = data.split("/");
    return `${a}-${m}-${d}`;
  }
  const id = numeroSeguro(entrega?.id);
  if (id > 100000000000) {
    const dt = new Date(id);
    if (!Number.isNaN(dt.getTime())) {
      return `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,"0")}-${String(dt.getDate()).padStart(2,"0")}`;
    }
  }
  return "";
}

function exibirToastConfirmacao(mensagem) {
  const toast = elemento("toastSucesso");
  if (!toast) return;
  elemento("toastSucessoMensagem").textContent = mensagem;
  bootstrap.Toast.getOrCreateInstance(toast).show();
}

function encontrarEntregaPorId(id) {
  return window.entregasGlobais.find(e => idsIguais(e.id, id));
}

/* MOTOS / NOMES */
function nomeMotoboy(id) {
  return nomesMotoboys[String(id)]?.nome || `Motoboy ${id}`;
}

function opcoesMotoboysHTML(incluirReserva = false, valorSelecionado = "") {
  const opcoes = Object.entries(nomesMotoboys).map(([id, dados]) =>
    `<option value="${id}" ${String(id) === String(valorSelecionado) ? "selected" : ""}>${escaparHTML(dados.nome)}</option>`
  );
  if (incluirReserva) opcoes.push(`<option value="reserva" ${String(valorSelecionado)==="reserva"?"selected":""}>Moto reserva</option>`);
  return opcoes.join("");
}

function atualizarNomesMotoboysUI() {
  document.querySelectorAll("[data-motoboy-id]").forEach(el => {
    const id = el.dataset.motoboyId;
    el.textContent = nomeMotoboy(id);
  });

  const selects = [
    ["motoboy", false],
    ["moto-editar-motoboy", true],
    ["ocorrencia-motoboy", false]
  ];

  selects.forEach(([id, reserva]) => {
    const select = elemento(id);
    if (!select) return;
    const valorAtual = select.value;
    if (id === "motoboy" && !valorAtual) {
      select.innerHTML = opcoesMotoboysHTML(false, "1");
    } else if (id === "ocorrencia-motoboy") {
      select.innerHTML = `<option value="">Selecione o motoboy</option>${opcoesMotoboysHTML(reserva, valorAtual)}`;
    } else {
      select.innerHTML = opcoesMotoboysHTML(reserva, valorAtual);
    }
  });

  window.GRSFolgas?.atualizarNomes();
  renderizarListaMotoboysConfig();

  const p = new URLSearchParams(location.search);
  if (p.get("m")) renderizarListas();
  else if (p.get("view") === "motos") renderizarMotos();
}

function renderizarListaMotoboysConfig() {
  const container = elemento("lista-motoboys-config");
  if (!container) return;
  container.innerHTML = Object.entries(nomesMotoboys).map(([id, dados]) => `
    <div class="motoboy-config-row">
      <div class="motoboy-config-id">${id}</div>
      <div class="motoboy-config-meta">
        <div class="motoboy-config-label">Motoboy ${id}</div>
        <div class="motoboy-config-help">Posição fixa do sistema</div>
      </div>
      <input type="text" class="form-control motoboy-config-input flex-grow-1" data-motoboy-input="${id}"
        value="${escaparHTML(dados.nome)}" maxlength="60" placeholder="Nome do motoboy"
        oninput="capitalizarInput(this)">
    </div>
  `).join("");
}

async function salvarNomesMotoboys() {
  const novos = {};
  for (const id of Object.keys(NOMES_MOTOBOYS_PADRAO)) {
    const input = document.querySelector(`[data-motoboy-input="${id}"]`);
    const nome = input?.value.trim() || "";
    if (!nome) return alert(`Informe o nome do Motoboy ${id}.`);
    novos[id] = {
      nome,
      cor: NOMES_MOTOBOYS_PADRAO[id].cor
    };
  }

  const nomesNormalizados = Object.values(novos).map(x => normalizarTexto(x.nome));
  if (new Set(nomesNormalizados).size !== nomesNormalizados.length) {
    return alert("Os nomes dos motoboys precisam ser diferentes entre si.");
  }

  try {
    await dbRefConfigMotoboys.set(novos);
    nomesMotoboys = novos;
    carregouNomesMotoboys = true;
    atualizarNomesMotoboysUI();
    exibirToastConfirmacao("✅ Nomes dos motoboys atualizados!");
  } catch (erro) {
    alert(`Erro ao salvar nomes: ${erro.message}`);
  }
}

/* FIREBASE */
function converterSnapshot(snapshot) {
  const dados = snapshot.val();
  if (!dados) return [];
  if (Array.isArray(dados)) {
    return dados.map((item, i) => item ? ({...item, firebaseKey: item.firebaseKey || String(i)}) : null).filter(Boolean);
  }
  return Object.entries(dados).filter(([,v]) => v && typeof v === "object")
    .map(([firebaseKey,v]) => ({...v, firebaseKey}));
}

// A lista operacional tem prioridade; alertas não bloqueiam sua renderização.
let notificacoesPendentes = false;
function agendarNotificacoesEntregas() {
  if (notificacoesPendentes) return;
  notificacoesPendentes = true;
  setTimeout(() => {
    notificacoesPendentes = false;
    try { window.GRSNotificacoes?.receber(window.entregasGlobais); }
    catch (erro) { console.warn("GRS notificacoes:", erro); }
  }, 0);
}

function iniciarListenersFirebase() {
  dbRefConfigMotoboys.on("value", snap => {
    const dados = snap.val();
    if (dados && typeof dados === "object") {
      nomesMotoboys = Object.fromEntries(Object.keys(NOMES_MOTOBOYS_PADRAO).map(id => [
        id,
        {
          nome: String(dados[id]?.nome || NOMES_MOTOBOYS_PADRAO[id].nome),
          cor: NOMES_MOTOBOYS_PADRAO[id].cor
        }
      ]));
    } else {
      nomesMotoboys = JSON.parse(JSON.stringify(NOMES_MOTOBOYS_PADRAO));
      dbRefConfigMotoboys.set(nomesMotoboys).catch(console.error);
    }
    carregouNomesMotoboys = true;
    atualizarNomesMotoboysUI();
    renderizarListas();
  }, erro => {
    carregouNomesMotoboys = true;
    console.error(erro);
    atualizarNomesMotoboysUI();
  });

  dbRefEntregas.on("value", snap => {
    window.entregasGlobais = converterSnapshot(snap).sort(GRSHistorico.ordenar);
    carregouEntregas = true;
    leituraEntregasValida = true;
    GRSControle.leituraOK();
    atualizarModuloGRS("entregas");
    GRSSLA.atualizarModal();
    agendarNotificacoesEntregas();
  }, erro => { carregouEntregas = true; leituraEntregasValida = false; console.error(erro); GRSControle.erroLeitura(erro); atualizarModuloGRS("entregas"); });

  dbRefAvisos.on("value", snap => {
    window.avisosGlobais = converterSnapshot(snap).sort((a,b) => numeroSeguro(b.id)-numeroSeguro(a.id));
    carregouAvisos = true;
    atualizarModuloGRS("avisos");
  }, erro => { carregouAvisos = true; console.error(erro); });

  dbRefOcorrencias.on("value", snap => {
    window.ocorrenciasGlobais = converterSnapshot(snap).sort((a,b) => numeroSeguro(b.id)-numeroSeguro(a.id));
    carregouOcorrencias = true;
    atualizarModuloGRS("ocorrencias");
  }, erro => { carregouOcorrencias = true; console.error(erro); });

  dbRefDavsAbertas.on("value", snap => {
    window.davsAbertasGlobais = converterSnapshot(snap).sort((a,b) => numeroSeguro(b.id)-numeroSeguro(a.id));
    carregouDavsAbertas = true;
    atualizarModuloGRS("davs-abertas");
  }, erro => { carregouDavsAbertas = true; console.error(erro); });

  dbRefMotos.on("value", snap => {
    const dados = snap.val();
    carregouMotos = true;
    if (dados) {
      motos = normalizarMotos(dados);
      salvarMotosLocalmente();
    } else {
      motos = criarMotosPadrao();
      dbRefMotos.set(motosParaObjeto()).catch(console.error);
    }
    atualizarModuloGRS("motos");
  }, erro => { carregouMotos = true; console.error(erro); });

  dbRefMotoLancamentos.on("value", snap => {
    window.motoLancamentosGlobais = converterSnapshot(snap);
    carregouLancamentos = true;
    atualizarModuloGRS("motos");
  }, erro => { carregouLancamentos = true; console.error(erro); });
}

/* ENTREGAS */
// O ID legado continua numérico (inclusive nos painéis externos). A chave push
// é a identidade persistente da entrega. O sufixo fracionário reduz colisões
// de IDs legados de cadastros simultâneos, sem consultar o servidor.
function novoIdEntrega(){
  const base=Date.now(), max=4096;
  const r=new Uint16Array(1);
  if(globalThis.crypto?.getRandomValues)globalThis.crypto.getRandomValues(r);else r[0]=Math.floor(Math.random()*65536);
  let parte=r[0]%max;
  for(let i=0;i<max;i++,parte=(parte+1)%max){
    const id=base+parte/max;
    if(!window.entregasGlobais.some(e=>String(e.id)===String(id)))return id;
  }
  throw new Error('Não foi possível gerar o identificador da entrega. Tente novamente.');
}
window.salvarEntrega = async function(event) {
  event.preventDefault();
  if (!GRSControle.podeCadastrar()) return;
  const dav = valorElemento("dav").trim();
  if (!dav || !valorElemento("vendedor").trim() || !valorElemento("cliente").trim() || !valorElemento("endereco").trim()) { GRSControle.mensagemCadastro("Preencha a DAV, vendedor, cliente e endereço.",true); return; }
  if (window.GRSFolgas && !GRSFolgas.podeCadastrar(valorElemento("motoboy"))) {
    GRSControle.mensagemCadastro("Selecione um entregador disponível.",true); return;
  }
  GRSControle.ocuparCadastro(true);
  const entrega = {
    dav,
    vendedor: valorElemento("vendedor").trim(),
    cliente: valorElemento("cliente").trim(),
    endereco: valorElemento("endereco").trim(),
    valor: numeroSeguro(valorElemento("valor")).toFixed(2),
    pagamento: valorElemento("pagamento", "Dinheiro"),
    observacoes: valorElemento("observacoes").trim(),
    motoboy: String(valorElemento("motoboy", "1")),
    status: "Pendente",
    data_lancamento: hojeISO(),
    hora_entrada: getHoraAtual(),
    timestamp_entrada: timestampServidor(),
    sla_ativo: configSLA.ativo,
    sla_ideal_minutos: configSLA.ideal,
    sla_minutos: configSLA.maximo,
    sla_alerta_minutos: configSLA.alerta,
    hora_na_rota: "",
    hora_conclusao: "",
    motivo_nao_entrega: "",
    conferida: false,
    status_conferencia: "Em Aberto"
  };
  try {
    // Uma gravação apenas. DAVs idênticas são permitidas; cada uma tem sua chave.
    const refNova = dbRefEntregas.push();
    const eventoKey = refNova.child("historico").push().key;
    const novo = GRSHistorico.novo({...entrega,id:novoIdEntrega()},eventoKey,timestampServidor(),nomeMotoboy(entrega.motoboy));
    await refNova.set(novo);
    elemento("form-entrega").reset();
    elemento("motoboy").value = "1";
    window.GRSFolgas?.aplicarCadastro(true);
    elemento("status-geocoding").textContent = "";
    avisosExibidos.clear();
    exibirToastConfirmacao(`✅ DAV #${dav} cadastrada!`);
    GRSControle.mensagemCadastro(`DAV #${dav} cadastrada com sucesso.`);
  } catch (erro) { GRSControle.mensagemCadastro(`Não foi possível cadastrar: ${erro.message}. Os dados foram mantidos.`,true); }
  finally { GRSControle.ocuparCadastro(false); elemento("dav").focus(); }
};

function dataOperacaoEntrega(e) { return GRSHistorico.dataOperacao(e,obterDataEntregaISO(e)); }
function entregaVisivelNaData(e,data){return GRSHistorico.visivelNaData(e,data,GRSViagensModelo.dia(GRSSLA.agora()),obterDataEntregaISO(e));}
const entregasEmAtualizacao = new Set();
// Encerramento administrativo de dias anteriores. Nunca inventa a hora real
// da entrega, não confere a nota. Viagens antigas são fechadas separadamente.
let encerrandoAntigas=false, diaOperacionalAtual=null;
async function encerrarEntregasAntigas(){
  if(encerrandoAntigas||!relogioSincronizado||!leituraEntregasValida||!GRSControle.conectado())return;
  encerrandoAntigas=true;
  try{
    const agora=GRSSLA.agora(),dia=GRSViagensModelo.dia(agora);
    if(diaOperacionalAtual&&diaOperacionalAtual!==dia){for(const id of ['filtro-data-admin','filtro-data-motoboy','filtro-data-conferencia']){const el=elemento(id);if(el?.value===diaOperacionalAtual)el.value=dia;}renderizarListas();}
    diaOperacionalAtual=dia;
    await GRSViagens.encerrarAntigas();
    const antigas=window.entregasGlobais.filter(e=>e.firebaseKey&&!entregasEmAtualizacao.has(e.firebaseKey)&&!GRSViagens.bloqueiaEncerramento(e)&&GRSHistorico.podeEncerrarAutomaticamente(e,agora)).slice(0,25);
    let total=0;
    for(const e of antigas){
      if(!GRSControle.conectado()||!leituraEntregasValida)break;
      if(await atualizarEntrega(e.id,'encerramento_automatico',{},e,true))total++;
    }
    if(total)console.info(`[GRS] ${total} entrega(s) antiga(s) marcada(s) automaticamente como Entregue.`);
  }finally{encerrandoAntigas=false;}
}

async function atualizarEntrega(id, acao, opcoes={}, esperado=null, silencioso=false) {
  const entrega = esperado || encontrarEntregaPorId(id);
  if (!entrega?.firebaseKey || entregasEmAtualizacao.has(entrega.firebaseKey)) return false;
  if (!GRSControle.conectado()) { if(!silencioso) GRSControle.aviso("Sem conexão","Aguarde a reconexão antes de alterar uma entrega."); return false; }
  const ref = dbRefEntregas.child(entrega.firebaseKey), chave = ref.child("historico").push().key;
  const nomes = Object.fromEntries(Object.entries(nomesMotoboys).map(([id,v])=>[id,v.nome]));
  entregasEmAtualizacao.add(entrega.firebaseKey);
  try {
    // Reverter um despacho vinculado exige alterar os dois nós juntos.
    // As demais ações continuam com a transação leve no nó da entrega.
    const voltaParaPendente = acao === "voltar" && entrega.status === "Na Rota";
    if (voltaParaPendente && entrega.viagem_atual_id) {
      const modelo = window.GRSViagensModelo;
      if (!modelo?.retirarDaSaida) throw new Error("Recarregue o GRS para atualizar o controle de saídas.");
      const resultado = await modelo.transacionar(db.ref(), modelo.retirarDaSaida, {
        esperado:entrega, eventKey:chave, stamp:timestampServidor(), now:GRSSLA.agora(), nomes
      });
      if (!resultado.ok) { if (!silencioso) GRSControle.aviso("Não foi possível voltar a entrega",resultado.erro); return false; }
      return true;
    }
    const resultado = await ref.transaction(atual=>{
      // Se outra sessão despachou a entrega numa viagem, não deixar vínculo órfão.
      if (voltaParaPendente && atual && (atual.viagem_atual_id || atual.timestamp_rota !== entrega.timestamp_rota)) return;
      return GRSHistorico.mudar(atual,entrega,acao,{...opcoes,nomes},chave,timestampServidor(),GRSSLA.agora());
    },undefined,false);
    if (!resultado.committed) { if(!silencioso) GRSControle.aviso("Entrega alterada","A entrega foi alterada ou esta ação não está mais disponível. Confira a lista e tente novamente."); return false; }
    return true;
  } catch(erro) { if(!silencioso) GRSControle.aviso("Não foi possível atualizar",erro.message); return false; }
  finally { entregasEmAtualizacao.delete(entrega.firebaseKey); }
}
window.colocarNaRota = id => atualizarEntrega(id,"despacho");
window.marcarComoEntregue = id => atualizarEntrega(id,"entregue");
window.marcarComoNaoEntregue = async function(id) {
  const e=encontrarEntregaPorId(id); if(!e || e.status!=="Na Rota")return;
  const motivo = await GRSControle.perguntar("Entrega não realizada",`Informe o motivo da não entrega da DAV #${e.dav}.`,"motivo");
  if (!motivo?.trim()) return;
  await atualizarEntrega(id,"nao_entregue",{motivo:motivo.trim()},e);
};
window.voltarStatusEntrega = id => atualizarEntrega(id,"voltar");
window.alterarMotoboyEntrega = async function(id, motoboy) {
  const e = encontrarEntregaPorId(id);
  if (e?.status === "Entregue") return GRSControle.aviso("Entrega concluída","Não é possível alterar uma entrega concluída.");
  if(!e||String(e.motoboy)===String(motoboy))return;
  if(!await atualizarEntrega(id,"troca",{motoboy},e))renderizarListas();
};
window.abrirReenvioEntrega = function(id) {
  const e=encontrarEntregaPorId(id); if(!e||e.status!=="Não Entregue")return;
  let m=document.getElementById("modalReenvioEntrega");
  if(!m){m=document.createElement("div");m.id="modalReenvioEntrega";m.className="modal fade";m.tabIndex=-1;m.setAttribute("aria-labelledby","grs-reenvio-titulo");document.body.appendChild(m);}
  m.innerHTML=`<div class="modal-dialog modal-dialog-centered"><div class="modal-content grs-detalhes-shell"><div class="modal-header grs-detalhes-header"><h5 class="modal-title" id="grs-reenvio-titulo">Reenviar entrega #${escaparHTML(e.dav)}</h5><button class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Fechar"></button></div><div class="modal-body"><p class="mb-2">Nova tentativa para <strong>${escaparHTML(e.cliente)}</strong>.</p><div class="grs-info-item mb-3"><div class="grs-detalhes-label">Motivo da tentativa anterior</div>${escaparHTML(textoSeguro(e.motivo_nao_entrega))}</div><label class="form-label fw-bold" for="grs-reenvio-motoboy">Entregador da nova tentativa</label><select class="form-select" id="grs-reenvio-motoboy">${Object.entries(nomesMotoboys).map(([id,d])=>`<option value="${id}" ${id===String(e.motoboy)?'selected':''}>${escaparHTML(d.nome)}</option>`).join('')}</select><small class="d-block text-muted mt-3">A entrega voltará para pendente, no topo da lista. O prazo da nova tentativa começa agora; o cadastro e o histórico original serão preservados.</small>${e.conferida?'<small class="d-block text-warning mt-2">A conferência será reaberta para a nova tentativa.</small>':''}</div><div class="modal-footer"><button class="btn btn-secondary btn-sm" data-bs-dismiss="modal">Cancelar</button><button class="btn btn-custom-primary" id="grs-reenvio-confirmar">Confirmar reenvio</button></div></div></div>`;
  const instancia=bootstrap.Modal.getOrCreateInstance(m);instancia.show();
  const btn=m.querySelector('#grs-reenvio-confirmar');btn.onclick=async()=>{
    const destino=m.querySelector('#grs-reenvio-motoboy').value;btn.disabled=true;
    try { if(await atualizarEntrega(id,"reenvio",{motoboy:destino},e)){
      instancia.hide();const p=new URLSearchParams(location.search);if(p.get('m')){history.pushState({},'',`index.html?m=${encodeURIComponent(destino)}`);elemento('filtro-data-motoboy').value=hojeISO();}else{elemento('filtro-data-admin').value=hojeISO();elemento('controle-filtro-status').value='';elemento('controle-busca').value='';elemento('controle-filtro-motoboy').value='';}elemento('motoboy-filtro-status').value='';elemento('motoboy-busca').value='';renderizarListas();exibirToastConfirmacao('✅ Entrega reenviada! Nova tentativa iniciada.');
    }}finally{btn.disabled=false;}
  };
};

window.resolverRetorno=async function(id){const e=encontrarEntregaPorId(id);if(!e||e.status!=='Não Entregue')return;if(await GRSControle.perguntar('Não reenviar entrega',`Retirar a DAV #${e.dav} da fila de retornadas? O status Não Entregue e o histórico serão mantidos.`)&&await atualizarEntrega(id,'resolver_retorno',{},e))exibirToastConfirmacao('Retorno resolvido.');};
window.removerEntrega = async function(id) {
  const e = encontrarEntregaPorId(id);
  if (!e?.firebaseKey || !await GRSControle.perguntar("Excluir entrega",`Excluir definitivamente a DAV #${e.dav}? Seu histórico também será apagado.`,"excluir")) return;
  if(!GRSControle.conectado()) return GRSControle.aviso("Sem conexão","Aguarde a reconexão para excluir a entrega.");
  try { await db.ref(`entregas/${e.firebaseKey}`).remove(); exibirToastConfirmacao("✅ Entrega excluída!"); }
  catch(erro){ GRSControle.aviso("Erro ao excluir",erro.message); }
};

window.marcarConferida = (id, status=true) =>
  atualizarEntrega(id, "conferencia", {status:Boolean(status)});

/* COPIAR DADOS DA ENTREGA */
const ICONE_COPIAR = `<svg viewBox="0 0 16 16" width="1em" height="1em" fill="currentColor" aria-hidden="true"><path d="M4 1.5A1.5 1.5 0 0 1 5.5 0h7A1.5 1.5 0 0 1 14 1.5v9a1.5 1.5 0 0 1-1.5 1.5H12v-1h.5a.5.5 0 0 0 .5-.5v-9a.5.5 0 0 0-.5-.5h-7a.5.5 0 0 0-.5.5V2H4z"/><path d="M1.5 4A1.5 1.5 0 0 0 0 5.5v9A1.5 1.5 0 0 0 1.5 16h7a1.5 1.5 0 0 0 1.5-1.5v-9A1.5 1.5 0 0 0 8.5 4zM1 5.5a.5.5 0 0 1 .5-.5h7a.5.5 0 0 1 .5.5v9a.5.5 0 0 1-.5.5h-7a.5.5 0 0 1-.5-.5z"/></svg>`;
const ICONE_COPIADO = `<svg viewBox="0 0 16 16" width="1em" height="1em" fill="currentColor" aria-hidden="true"><path d="M13.78 3.72a.75.75 0 0 1 0 1.06l-7 7a.75.75 0 0 1-1.06 0l-3.5-3.5a.75.75 0 1 1 1.06-1.06L6.25 10.19l6.47-6.47a.75.75 0 0 1 1.06 0z"/></svg>`;

async function copiarTexto(texto) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch (_) { /* cai no fallback */ }
  // fallback para http / navegadores antigos
  const ta = document.createElement("textarea");
  ta.value = texto;
  ta.setAttribute("readonly", "");
  ta.style.cssText = "position:fixed;top:-1000px;opacity:0";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch (_) {}
  document.body.removeChild(ta);
  return ok;
}

window.copiarDadosEntrega = async (id, btn) => {
  const e = encontrarEntregaPorId(id);
  if (!e) return;
  const texto = [e.cliente, e.endereco, e.vendedor].map(v => textoSeguro(v)).join("\n");
  const ok = await copiarTexto(texto);
  if (!btn) return;
  clearTimeout(btn._timer);
  btn.classList.toggle("copiado", ok);
  btn.classList.toggle("erro", !ok);
  btn.innerHTML = ok ? ICONE_COPIADO : "✕";
  btn.title = ok ? "Copiado!" : "Não foi possível copiar";
  btn._timer = setTimeout(() => {
    btn.classList.remove("copiado", "erro");
    btn.innerHTML = ICONE_COPIAR;
    btn.title = "Copiar cliente, endereço e vendedor";
  }, 1500);
};

/* CARDS DE ENTREGA */
function criarCardEntrega(entrega, permitirTroca, painelAdmin) {
  const card = document.createElement("div");
  const idJS = JSON.stringify(String(entrega.id));
  const motoboyId = String(entrega.motoboy || "");
  const motoboy = nomesMotoboys[motoboyId] || {nome:`Motoboy ${motoboyId}`, cor:"#6c757d"};
  const badges = {"Pendente":"bg-warning text-dark","Na Rota":"bg-warning text-dark","Entregue":"bg-success","Não Entregue":"bg-danger"};
  let seletor = `<span class="badge badge-custom-primary">${escaparHTML(motoboy.nome)}</span>`;

  if (permitirTroca) {
    const options = Object.entries(nomesMotoboys).map(([id,d]) =>
      `<option value="${id}" ${id===motoboyId?"selected":""}>${escaparHTML(d.nome)}</option>`).join("");
    seletor = `<select class="select-motoboy-card" onchange='alterarMotoboyEntrega(${idJS},this.value)' ${entrega.status==="Entregue"?"disabled":""}>${options}</select>`;
  }

  let acao = "";
  if (entrega.status === "Pendente") acao = `<button onclick='colocarNaRota(${idJS})' class="btn btn-sm btn-primary">🚀 Despachar</button>`;
  if (entrega.status === "Na Rota") {
    acao = painelAdmin ? `<span class="badge bg-warning text-dark">🛵 Em trânsito</span>` :
      `<button onclick='marcarComoEntregue(${idJS})' class="btn btn-sm btn-success">✅ Entregue</button>
       <button onclick='marcarComoNaoEntregue(${idJS})' class="btn btn-sm btn-danger">❌ Não entregue</button>`;
  }
  if (entrega.status === "Não Entregue") acao = `<button onclick='abrirReenvioEntrega(${idJS})' class="btn btn-sm btn-custom-primary">🔄 Reenviar</button>`;
  const resolver = entrega.status==='Não Entregue'&&!entrega.retorno_resolvido ? `<button type="button" class="btn btn-sm btn-outline-secondary" onclick='resolverRetorno(${idJS})'>Não reenviar</button>` : '';
  const voltar = entrega.status !== "Pendente" ? `<button onclick='voltarStatusEntrega(${idJS})' class="btn btn-sm btn-outline-warning">↩️ Voltar</button>` : "";

  if(painelAdmin) return GRSControle.criarCard(entrega,{idJS,motoboy,seletor,acao,voltar,resolver});
  const pausa=GRSAlmoco.pausada(entrega),classes={"Pendente":"pendente","Na Rota":"rota","Entregue":"entregue","Não Entregue":"falha"};
  card.className='card controle-entrega grs-motoboy-card';
  card.style.setProperty('--driver-color',motoboy.cor);
  const t=v=>escaparHTML(textoSeguro(v,'—'));
  card.innerHTML=`<div class="controle-card-body">
    <div class="controle-card-top"><div class="controle-card-ident"><span class="controle-dav">#${t(entrega.dav)} · ${t(entrega.hora_reenvio||entrega.hora_entrada)}</span>${GRSHistorico.tentativa(entrega)>1?`<span class="controle-tentativa">${GRSHistorico.tentativa(entrega)}ª tentativa</span>`:''}</div><span class="controle-status status-${pausa?'almoco':classes[entrega.status]||'outro'}">${pausa?'Entregador em almoço':t(entrega.status)}</span></div>
    <div class="controle-card-main"><div class="controle-cliente"><strong>${t(entrega.cliente)}</strong><div class="controle-endereco">${t(entrega.endereco)}<button type="button" class="btn-copiar-entrega" onclick='copiarDadosEntrega(${idJS},this)' title="Copiar cliente, endereço e vendedor" aria-label="Copiar dados">${ICONE_COPIAR}</button></div><small class="grs-motoboy-vendedor">Vendedor: ${t(entrega.vendedor)}</small></div><div class="controle-card-preco"><strong class="controle-card-money">${formatarMoeda(entrega.valor)}</strong><div class="controle-card-pay">${t(entrega.pagamento)}</div></div></div>
    ${entrega.observacoes?`<div class="controle-card-obs"><b>Obs.</b> ${t(entrega.observacoes)}</div>`:''}${entrega.status==='Não Entregue'?`<div class="controle-card-obs falha"><b>Motivo:</b> ${t(entrega.motivo_nao_entrega)}</div>`:''}
    <div class="controle-card-footer"><div class="controle-horas grs-motoboy-horas"><span>Cadastro ${t(entrega.hora_reenvio||entrega.hora_entrada)}</span><span>Saída ${t(entrega.hora_na_rota)}</span><span>Conclusão ${t(entrega.hora_conclusao)}</span></div><div class="controle-card-actions">${acao}<button type="button" class="btn btn-sm btn-outline-secondary controle-detalhes">Detalhes</button><div class="dropdown"><button type="button" class="btn btn-sm btn-outline-secondary controle-mais" data-bs-toggle="dropdown" aria-label="Mais ações">⋯</button><div class="dropdown-menu dropdown-menu-end controle-card-menu">${voltar?`<div>${voltar}</div>`:''}${resolver?`<div>${resolver}</div>`:''}<div><button type="button" onclick='removerEntrega(${idJS})' class="btn btn-sm btn-outline-danger">Excluir entrega</button></div></div></div></div></div>
  </div>`;
  card.querySelector('.controle-detalhes').onclick=()=>abrirDetalhesEntrega(entrega);
  GRSSLA.tornarClicavel(card,()=>abrirDetalhesEntrega(entrega));
  return card;
}

function renderizarListaAdmin() { GRSControle.renderizar(); }

let motoboyFiltroAtual=null;
function filtrarEntregasMotoboy(id){
  const data=valorElemento('filtro-data-motoboy'),status=valorElemento('motoboy-filtro-status'),q=normalizarTexto(valorElemento('motoboy-busca')).replace(/^#/,'');
  return window.entregasGlobais.filter(e=>String(e.motoboy)===String(id)&&entregaVisivelNaData(e,data)&&(!status||(status==='Retornadas'?GRSHistorico.retornada(e):e.status===status))&&(!q||[e.dav,e.cliente,e.endereco,e.vendedor].some(v=>normalizarTexto(v).includes(q)))).sort(GRSHistorico.ordenarOperacao);
}
function renderizarListaMotoboy(id) {
  const c=elemento('lista-motoboy'),busca=elemento('motoboy-busca'),status=elemento('motoboy-filtro-status');
  if(motoboyFiltroAtual!==String(id)){motoboyFiltroAtual=String(id);busca.value='';status.value='';}
  elemento('titulo-motoboy').textContent=nomeMotoboy(id);
  atualizarAlmocoUI();
  GRSViagens.renderizar();
  const lista=filtrarEntregasMotoboy(id);
  const total=window.entregasGlobais.filter(e=>String(e.motoboy)===String(id)&&entregaVisivelNaData(e,valorElemento('filtro-data-motoboy'))).length;
  elemento('motoboy-resultados').textContent=carregouEntregas?`${lista.length} de ${total} entrega(s)`:'Carregando entregas…';
  if(!lista.length){c.innerHTML='<div class="grs-motoboy-vazio text-center text-muted py-5">Nenhuma entrega encontrada.</div>';return;}
  const nomes=JSON.stringify(nomesMotoboys);
  GRSPerformance.cards(c,lista,e=>e.firebaseKey||e.id,e=>JSON.stringify([e,nomes,GRSAlmoco.pausada(e)]),e=>criarCardEntrega(e,false,false));
}

/* ALMOÇO - controle exclusivo das abas administrativas dos entregadores. */
let almocoOcupado=false;
function atualizarAlmocoUI(){
  const btn=elemento("almoco-toggle"),label=elemento("almoco-situacao"),id=new URLSearchParams(location.search).get("m");
  if(!btn||!label||!["1","2","3","4"].includes(id))return;
  const ativa=GRSAlmoco.ativa(id),pronto=GRSAlmoco.pronto();
  btn.disabled=almocoOcupado||!pronto||!GRSControle.conectado();
  btn.textContent=almocoOcupado?"Salvando…":ativa?"Encerrar almoço":"Iniciar almoço";
  btn.className=`btn btn-sm ${ativa?"btn-success":"btn-outline-secondary"}`;
  label.textContent=!pronto?(GRSAlmoco.erro()?"Situação do almoço indisponível":"Carregando situação do almoço…"):ativa?`Em almoço desde ${new Date(GRSAlmoco.inicioAtivo(id)).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"})} · Pausa apenas nas entregas em rota`:"Disponível para entregas";
}
function iniciarAlmoco(){
  const ref=db.ref("configuracoes/almocos");
  ref.on("value",snap=>{GRSAlmoco.carregar(snap.val());atualizarAlmocoUI();GRSSLA.atualizarModal();const p=new URLSearchParams(location.search);if(p.get("m"))renderizarListaMotoboy(p.get("m"));else if(!p.get("view"))renderizarListaAdmin();},erro=>{GRSAlmoco.falhou();console.error(erro);atualizarAlmocoUI();GRSSLA.atualizarModal();const p=new URLSearchParams(location.search);if(p.get("m"))renderizarListaMotoboy(p.get("m"));else if(!p.get("view"))renderizarListaAdmin();});
  elemento("almoco-toggle").onclick=async()=>{
    const id=new URLSearchParams(location.search).get("m");
    if(!["1","2","3","4"].includes(id)||almocoOcupado||!GRSAlmoco.pronto()||!GRSControle.conectado())return;
    const anterior=GRSAlmoco.chaveAtiva(id),nome=nomeMotoboy(id);
    almocoOcupado=true;atualizarAlmocoUI();
    try{
      if(!await GRSControle.perguntar(anterior?"Encerrar almoço":"Iniciar almoço",anterior?`${nome} voltou? Os prazos das entregas em rota voltarão a contar. As pendentes já estão contando normalmente.`:`${nome} vai almoçar? Somente as entregas em rota terão o prazo pausado até o retorno. As pendentes continuarão contando normalmente.`))return;
      if(!GRSControle.conectado())throw new Error("Sem conexão com Firebase.");
      const no=ref.child(id),chave=no.child("intervalos").push().key;
      const r=await no.transaction(atual=>GRSAlmoco.mudar(atual,anterior,chave,timestampServidor()),undefined,false);
      if(!r.committed)throw new Error("A situação foi alterada em outro computador. Confira e tente novamente.");
      exibirToastConfirmacao(anterior?`${nome} retornou do almoço.`:`Almoço de ${nome} iniciado.`);
    }catch(e){GRSControle.aviso("Não foi possível atualizar almoço",e.message);}finally{almocoOcupado=false;atualizarAlmocoUI();}
  };
}

/* CONFERÊNCIA */
function renderizarConferencia() {
  const tbody = elemento("tbody-conferencia");
  const filtro = valorElemento("filtro-data-conferencia");
  const lista = window.entregasGlobais.filter(e => {
    const p = normalizarTexto(e.pagamento);
    return (p.includes("dinheiro") || p.includes("cartao")) && e.conferida !== true &&
      normalizarTexto(e.status_conferencia) !== "conferida" && (!filtro || dataOperacaoEntrega(e)===filtro);
  }).sort((a,b)=>numeroSeguro(a.id)-numeroSeguro(b.id));

  tbody.innerHTML = "";
  if (!lista.length) return tbody.innerHTML = `<tr><td colspan="10" class="text-center text-muted py-4">Nenhuma entrega pendente.</td></tr>`;
  indiceConferencia = Math.min(indiceConferencia, lista.length-1);

  lista.forEach((e,i) => {
    const tr = document.createElement("tr");
    tr.dataset.id = e.id;
    if (i===indiceConferencia) tr.classList.add("row-selected");
    tr.onclick = ev => { if (!ev.target.closest("button")) selecionarLinhaConferencia(i); };
    const idJS = JSON.stringify(String(e.id));
    tr.innerHTML = `<td>${formatarDataCompleta(obterDataEntregaISO(e))}</td><td><strong>#${escaparHTML(e.dav)}</strong></td>
      <td>${escaparHTML(e.vendedor)}</td><td>${escaparHTML(e.cliente)}</td><td><small>${escaparHTML(e.endereco)}</small></td>
      <td><strong>${formatarMoeda(e.valor)}</strong></td><td>${escaparHTML(e.pagamento)}</td>
      <td>${escaparHTML(nomeMotoboy(e.motoboy))}</td><td><span class="badge bg-warning text-dark">Em aberto</span></td>
      <td><button class="btn btn-sm btn-success" onclick='executarConferencia(${idJS})'>✅ Conferir</button></td>`;
    tbody.appendChild(tr);
  });
}

function selecionarLinhaConferencia(index) {
  const linhas = [...document.querySelectorAll("#tbody-conferencia tr[data-id]")];
  if (!linhas.length) return;
  indiceConferencia = Math.max(0,Math.min(index,linhas.length-1));
  linhas.forEach((l,i)=>l.classList.toggle("row-selected",i===indiceConferencia));
  linhas[indiceConferencia]?.scrollIntoView({block:"nearest"});
}

async function executarConferencia(id) {
  if(await window.marcarConferida(id,true)) historicoConferidos.push(String(id));
}

/* AVISOS */
window.salvarAviso = async function(event) {
  event.preventDefault();
  const nome = valorElemento("aviso-nome").trim();
  const aviso = valorElemento("aviso-texto").trim();
  if (!nome || !aviso) return;
  await dbRefAvisos.push().set({id:Date.now(),nome,aviso,data:hojeISO()});
  elemento("form-aviso").reset();
  exibirToastConfirmacao("✅ Aviso adicionado!");
};

window.excluirAviso = async function(key) {
  if (confirm("Excluir este aviso?")) await db.ref(`avisos/${key}`).remove();
};

function grsRegistroBusca(q, valores) {
  const termos = normalizarTexto(q).split(/\s+/).filter(Boolean);
  const texto = normalizarTexto(valores.map(v => String(v ?? "")).join(" "));
  return termos.every(t => texto.includes(t));
}

function renderizarAvisos() {
  const c = elemento("lista-avisos");
  if (!c) return;
  const busca = valorElemento("busca-avisos");
  const lista = (window.avisosGlobais || []).filter(a => grsRegistroBusca(busca, [a.nome, a.aviso]));
  const total = elemento("grs-avisos-count");
  if (total) total.textContent = carregouAvisos ? `${lista.length} de ${window.avisosGlobais.length} aviso(s)` : "Carregando...";
  c.innerHTML = "";
  if (!carregouAvisos) return c.innerHTML = `<div class="grs-reg-empty">Carregando avisos...</div>`;
  if (!lista.length) return c.innerHTML = `<div class="grs-reg-empty">${busca.trim() ? "Nenhum aviso encontrado para esta busca." : "Nenhum aviso cadastrado."}</div>`;
  const fragmento = document.createDocumentFragment();
  lista.forEach(a => {
    const card = document.createElement("article");
    card.className = "grs-reg-card";
    card.innerHTML = `<div class="grs-reg-card-top"><div><div class="grs-reg-meta">PALAVRA-CHAVE</div><h3 class="grs-reg-card-title">${escaparHTML(textoSeguro(a.nome))}</h3></div><span class="grs-reg-date">${escaparHTML(formatarDataCompleta(a.data))}</span></div>
      <div class="grs-reg-message">${escaparHTML(a.aviso)}</div><div class="grs-reg-footer"><span class="grs-reg-meta">Aviso de cadastro</span><button type="button" class="grs-reg-delete"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V3h8v3M19 6l-1 15H6L5 6M10 10v7m4-7v7"/></svg> Excluir</button></div>`;
    card.querySelector("button").onclick = () => excluirAviso(a.firebaseKey);
    fragmento.appendChild(card);
  });
  c.appendChild(fragmento);
}

function paraDataISO(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Início (sexta-feira) do ciclo semanal sexta->quinta que contém a data informada.
// Filtragem por intervalo de datas reais (sem "número de semana"), evitando qualquer
// dependência do cálculo de semana ISO nativo do navegador (que é sempre segunda->domingo
// e não pode ser alterado via <input type="week">).
function inicioCicloSextaISO(dataRef) {
  const s = String(dataRef || hojeISO()).substring(0, 10);
  const d = new Date(`${s}T12:00:00`);
  if (Number.isNaN(d.getTime())) return "";

  // getDay(): 0=domingo...6=sábado. Distância até a sexta-feira anterior (ou o próprio dia, se já for sexta).
  const diasDesdeSexta = (d.getDay() - 5 + 7) % 7;
  d.setDate(d.getDate() - diasDesdeSexta);
  return paraDataISO(d);
}

// Fim (quinta-feira) do ciclo semanal sexta->quinta que contém a data informada.
function fimCicloSextaISO(dataRef) {
  const inicio = inicioCicloSextaISO(dataRef);
  if (!inicio) return "";
  const d = new Date(`${inicio}T12:00:00`);
  d.setDate(d.getDate() + 6);
  return paraDataISO(d);
}

window.salvarOcorrencia = async function(event) {
  event.preventDefault();

  const vendedor = valorElemento("ocorrencia-vendedor").trim();
  const dav = valorElemento("ocorrencia-dav").trim();
  const cliente = valorElemento("ocorrencia-cliente").trim();
  const motoboy = valorElemento("ocorrencia-motoboy").trim();
  const motoboyNome = nomeMotoboy(motoboy);
  const endereco = valorElemento("ocorrencia-endereco").trim();
  const motivo = valorElemento("ocorrencia-motivo").trim();

  if (!vendedor || !dav || !cliente || !motoboy || !endereco || !motivo) {
    return alert("Preencha todos os campos da ocorrência.");
  }

  const ref = dbRefOcorrencias.push();

  try {
    await ref.set({
      id: Date.now(),
      vendedor,
      dav,
      cliente,
      motoboy,
      motoboyNome,
      endereco,
      motivo,
      data: hojeISO(),
      criado_em: new Date().toISOString()
    });

    elemento("form-ocorrencia").reset();
    elemento("ocorrencia-motoboy").value = "";

    exibirToastConfirmacao(`✅ Ocorrência da DAV #${dav} registrada!`);
    renderizarOcorrencias();
  } catch (erro) {
    alert(`Erro ao registrar ocorrência: ${erro.message}`);
  }
};

window.excluirOcorrencia = async function(key) {
  if (!key || !confirm("Deseja excluir esta ocorrência?")) return;

  try {
    await db.ref(`ocorrencias/${key}`).remove();
    exibirToastConfirmacao("✅ Ocorrência excluída!");
  } catch (erro) {
    alert(`Erro ao excluir ocorrência: ${erro.message}`);
  }
};

window.limparFiltroOcorrencias = function() {
  if (elemento("filtro-ocorrencias-inicio")) elemento("filtro-ocorrencias-inicio").value = "";
  if (elemento("filtro-ocorrencias-fim")) elemento("filtro-ocorrencias-fim").value = "";
  renderizarOcorrencias();
};

function renderizarOcorrencias() {
  const c = elemento("lista-ocorrencias");
  if (!c) return;

  // Filtro por intervalo de datas reais. Campo vazio = sem limite naquele lado.
  // Ambos vazios = mostra todas as ocorrências (comportamento explícito de "limpar filtro").
  const inicio = valorElemento("filtro-ocorrencias-inicio");
  const fim = valorElemento("filtro-ocorrencias-fim");

  const busca = valorElemento("busca-ocorrencias");
  const periodo = (window.ocorrenciasGlobais || []).filter(o => {
    const data = String(o.data || "").substring(0, 10);
    if (inicio && data < inicio) return false;
    if (fim && data > fim) return false;
    return true;
  });

  const lista = periodo.filter(o => grsRegistroBusca(busca, [o.dav, o.cliente, o.vendedor, o.motoboyNome, o.motoboy, o.endereco, o.motivo]));
  const contador = elemento("grs-ocorrencias-count");
  if (contador) contador.textContent = carregouOcorrencias ? `${lista.length} de ${periodo.length} registro(s)` : "Carregando...";

  if (elemento("resumo-semana-ocorrencias")) {
    let texto = "Todas as ocorrências";
    if (inicio && fim) texto = `${formatarDataCompleta(inicio)} a ${formatarDataCompleta(fim)}`;
    else if (inicio) texto = `A partir de ${formatarDataCompleta(inicio)}`;
    else if (fim) texto = `Até ${formatarDataCompleta(fim)}`;
    elemento("resumo-semana-ocorrencias").textContent = texto;
  }

  c.innerHTML = "";
  if (!carregouOcorrencias) return c.innerHTML = `<div class="grs-reg-empty">Carregando ocorrências...</div>`;
  if (!lista.length) return c.innerHTML = `<div class="grs-reg-empty">Nenhuma ocorrência encontrada${busca.trim() ? " para esta busca" : (inicio || fim) ? " neste período" : ""}.</div>`;
  const fragmento = document.createDocumentFragment();
  lista.forEach(o => {
    const card = document.createElement("article");
    card.className = "grs-reg-card occ";
    card.innerHTML = `<div class="grs-reg-card-top"><div><div class="grs-reg-meta">DAV #${escaparHTML(textoSeguro(o.dav))}</div><h3 class="grs-reg-card-title">${escaparHTML(textoSeguro(o.cliente))}</h3></div><span class="grs-reg-date">${escaparHTML(formatarDataCompleta(o.data))}</span></div>
      <div class="grs-reg-meta"><b>Vendedor:</b> ${escaparHTML(textoSeguro(o.vendedor))} · <b>Motoboy:</b> ${escaparHTML(textoSeguro(o.motoboyNome || o.motoboy))}</div>
      <div class="grs-reg-message"><b>Endereço:</b> ${escaparHTML(textoSeguro(o.endereco))}</div>
      <div class="grs-reg-motive"><b>Motivo da ocorrência</b>${escaparHTML(textoSeguro(o.motivo))}</div>
      <div class="grs-reg-footer"><span class="grs-reg-meta">Registro de ocorrência</span><button type="button" class="grs-reg-delete"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V3h8v3M19 6l-1 15H6L5 6M10 10v7m4-7v7"/></svg> Excluir ocorrência</button></div>`;
    card.querySelector("button").onclick = () => excluirOcorrencia(o.firebaseKey);
    fragmento.appendChild(card);
  });
  c.appendChild(fragmento);
}

/* DAV'S ABERTAS */
const SITUACOES_DAV = {
  vendedor: "Informado ao vendedor",
  cliente:  "Mensagem enviada ao cliente",
  armario:  "Armário",
  entrega:  "Entrega",
  cancelar: "Cancelar"
};

/* "" = todas | "sem" = só as que não têm situação | resto = chave de SITUACOES_DAV */
function preencherFiltroSituacaoDav() {
  const select = elemento("filtro-situacao-dav");
  if (!select) return;
  const atual = select.value;
  select.innerHTML = `
    <option value="">Todas</option>
    <option value="sem">Sem situação</option>
    ${Object.entries(SITUACOES_DAV).map(([valor, rotulo]) =>
      `<option value="${valor}">${rotulo}</option>`
    ).join("")}`;
  select.value = atual || "";
}

function situacaoValidaDav(dav) {
  return SITUACOES_DAV[dav?.situacao] ? dav.situacao : "";
}

/* Popula o filtro de vendedor com os nomes cadastrados + quaisquer nomes já usados nas DAVs */
function preencherFiltroVendedorDav() {
  const select = elemento("filtro-vendedor-dav");
  if (!select) return;
  const atual = select.value;
  const doDados = (window.davsAbertasGlobais || []).map(d => textoSeguro(d.vendedor)).filter(Boolean);
  const vendedores = [...new Set([...getVendedores(), ...doDados])].sort((a, b) => a.localeCompare(b, "pt-BR"));
  select.innerHTML = `
    <option value="">Todos</option>
    ${vendedores.map(v => `<option value="${escaparHTML(v)}">${escaparHTML(v)}</option>`).join("")}`;
  select.value = vendedores.includes(atual) ? atual : "";
}

function davsAbertasFiltradas() {
  let lista = window.davsAbertasGlobais || [];
  const filtroSituacao = valorElemento("filtro-situacao-dav");
  const filtroVendedor = valorElemento("filtro-vendedor-dav");

  if (filtroSituacao === "sem") lista = lista.filter(d => situacaoValidaDav(d) === "");
  else if (filtroSituacao) lista = lista.filter(d => situacaoValidaDav(d) === filtroSituacao);

  if (filtroVendedor) lista = lista.filter(d => textoSeguro(d.vendedor) === filtroVendedor);

  return lista;
}

window.salvarDavAberta = async function(event) {
  event.preventDefault();

  const comanda = valorElemento("dav-aberta-comanda").trim();
  const cliente = valorElemento("dav-aberta-cliente").trim();
  const vendedor = valorElemento("dav-aberta-vendedor").trim();
  const data = valorElemento("dav-aberta-data");
  const valorInformado = valorElemento("dav-aberta-valor").trim();
  const valor = numeroSeguro(valorInformado);

  if (!comanda || !cliente || !vendedor || !data || !valorInformado || valor < 0) {
    return alert("Preencha todos os campos da DAV aberta.");
  }

  try {
    await dbRefDavsAbertas.push().set({
      id: Date.now(), comanda, cliente, vendedor, data, valor,
      situacao: "", criado_em: new Date().toISOString()
    });
    elemento("form-dav-aberta").reset();
    fecharAutocompleteVendedor("dav-aberta-vendedor");
    elemento("dav-aberta-data").value = hojeISO();
    elemento("dav-aberta-comanda").focus();
    exibirToastConfirmacao("✅ DAV aberta adicionada!");
  } catch (erro) {
    alert(`Erro ao adicionar DAV aberta: ${erro.message}`);
  }
};

window.alterarSituacaoDavAberta = async function(key, situacao) {
  if (!key) return;
  try {
    await db.ref(`davs_abertas/${key}`).update({ situacao });
  } catch (erro) {
    alert(`Erro ao atualizar situação: ${erro.message}`);
  }
};

window.excluirDavAberta = async function(key) {
  if (!key) return;
  try {
    await db.ref(`davs_abertas/${key}`).remove();
    exibirToastConfirmacao("✅ DAV aberta excluída!");
  } catch (erro) {
    alert(`Erro ao excluir DAV aberta: ${erro.message}`);
  }
};

function renderizarDavsAbertas() {
  const c = elemento("lista-davs-abertas");
  if (!c) return;

  preencherFiltroVendedorDav();

  const total = (window.davsAbertasGlobais || []).length;
  const lista = davsAbertasFiltradas();
  const filtrando = !!valorElemento("filtro-situacao-dav") || !!valorElemento("filtro-vendedor-dav");
  const plural = n => `${n} DAV${n === 1 ? "" : "s"} aberta${n === 1 ? "" : "s"}`;

  const resumo = elemento("resumo-davs-abertas");
  if (resumo) resumo.textContent = filtrando ? `${lista.length} de ${plural(total)}` : plural(total);
  c.innerHTML = "";

  if (!carregouDavsAbertas) {
    c.innerHTML = `<div class="col-12 text-center text-muted py-4">Carregando...</div>`;
    return;
  }
  if (!total) {
    c.innerHTML = `<div class="col-12 text-center text-muted py-5">Nenhuma DAV aberta cadastrada.</div>`;
    return;
  }
  if (!lista.length) {
    c.innerHTML = `<div class="col-12 text-center text-muted py-5">Nenhuma DAV aberta com esse filtro.</div>`;
    return;
  }

  lista.forEach(dav => {
    const situacao = situacaoValidaDav(dav);
    const card = document.createElement("div");
    card.className = "col-md-6";
    card.innerHTML = `
      <article class="dav-aberta-card ${situacao ? `dav-status-${situacao}` : ""}">
        <div class="dav-aberta-topo">
          <div>
            <div class="dav-aberta-label">COMANDA</div>
            <div class="dav-aberta-comanda">#${escaparHTML(textoSeguro(dav.comanda))}</div>
          </div>
          <div class="d-flex align-items-center gap-2">
            <span class="dav-aberta-data">${escaparHTML(formatarDataCompleta(dav.data))}</span>
            <button type="button" class="btn btn-sm dav-aberta-excluir" aria-label="Excluir DAV aberta" title="Excluir DAV aberta">×</button>
          </div>
        </div>
        <div class="dav-aberta-cliente">${escaparHTML(textoSeguro(dav.cliente))}</div>
        <div class="dav-aberta-vendedor">👤 ${escaparHTML(textoSeguro(dav.vendedor))}</div>
        <div class="dav-aberta-rodape">
          <strong>${formatarMoeda(dav.valor)}</strong>
          <select class="form-select form-select-sm dav-aberta-situacao" aria-label="Situação da DAV">
            <option value="" ${situacao === "" ? "selected" : ""}>Sem situação</option>
            ${Object.entries(SITUACOES_DAV).map(([valor, rotulo]) =>
              `<option value="${valor}" ${situacao === valor ? "selected" : ""}>${rotulo}</option>`
            ).join("")}
          </select>
        </div>
      </article>`;

    card.querySelector("select").onchange = event => alterarSituacaoDavAberta(dav.firebaseKey, event.target.value);
    card.querySelector(".dav-aberta-excluir").onclick = () => excluirDavAberta(dav.firebaseKey);
    if (situacao === "entrega") window.GRSDavConsulta?.ativar(card, dav, () => ({
      entregas: window.entregasGlobais, pronto: leituraEntregasValida,
      conectado: GRSControle.conectado(), data: obterDataEntregaISO,
      formatData: formatarDataCompleta, motoboy: nomeMotoboy, moeda: formatarMoeda
    }));
    c.appendChild(card);
  });
}

function checarAvisosCliente(input) {
  const cliente = normalizarTexto(input?.value);
  if (!cliente) { avisosExibidos.clear(); filaAvisos=[]; return; }
  window.avisosGlobais.forEach(a => {
    const chave = normalizarTexto(a.nome);
    const id = a.firebaseKey || a.id;
    if (chave && cliente.split(/\s+/).includes(chave) && !avisosExibidos.has(id)) {
      avisosExibidos.add(id); filaAvisos.push(a);
    }
  });
  exibirProximoAviso();
}

function exibirProximoAviso() {
  const modal = elemento("modalAvisoAlerta");
  if (!modal || avisoAlertaFase !== "fechado" || !filaAvisos.length) return;
  const a = filaAvisos.shift();
  elemento("avisoAlertaNome").textContent = a.nome;
  elemento("avisoAlertaTexto").textContent = a.aviso;
  modalAvisoInstance = bootstrap.Modal.getOrCreateInstance(modal);
  avisoAlertaFase = "abrindo";
  avisoFecharAoAbrir = false;
  modalAvisoInstance.show();
}

function confirmarAvisoAlerta() {
  if (avisoAlertaFase === "abrindo") { avisoFecharAoAbrir = true; return; }
  if (avisoAlertaFase !== "aberto") return;
  avisoAlertaFase = "fechando";
  modalAvisoInstance?.hide();
}

function inicializarAlertaAviso() {
  const modal = elemento("modalAvisoAlerta");
  const botao = elemento("btnConfirmarAvisoAlerta");
  if (!modal || !botao) return;
  botao.onclick = confirmarAvisoAlerta;
  modal.addEventListener("shown.bs.modal", () => {
    avisoAlertaFase = "aberto";
    if (avisoFecharAoAbrir) confirmarAvisoAlerta();
    else botao.focus({preventScroll:true});
  });
  modal.addEventListener("hidden.bs.modal", () => {
    avisoAlertaFase = "fechado";
    avisoFecharAoAbrir = false;
    if (filaAvisos.length) exibirProximoAviso();
    else if (!elemento("view-admin")?.classList.contains("d-none")) elemento("cliente")?.focus({preventScroll:true});
  });
  // Captura antes dos atalhos globais e da submissão implícita do formulário.
  document.addEventListener("keydown", e => {
    if (e.key !== "Enter" || (avisoAlertaFase === "fechado" && !(e.repeat && avisoEnterPressionado))) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.repeat || e.isComposing) return;
    avisoEnterPressionado = true;
    confirmarAvisoAlerta();
  }, true);
  document.addEventListener("keyup", e => {
    if (e.key === "Enter" && avisoEnterPressionado) {
      avisoEnterPressionado = false;
      e.preventDefault(); e.stopImmediatePropagation();
    }
  }, true);
  window.addEventListener("blur", () => { avisoEnterPressionado = false; });
}

/* VENDEDORES */
function getVendedores() {
  try { return JSON.parse(localStorage.getItem("grs_vendedores")) || ["Carlos","Ana","Roberto","Lorraine"]; }
  catch { return ["Carlos","Ana","Roberto","Lorraine"]; }
}

function salvarVendedores(lista) {
  localStorage.setItem("grs_vendedores",JSON.stringify(lista));
  atualizarVendedoresUI();
}

function adicionarVendedor() {
  const input = elemento("novo-vendedor-input");
  const nome = input.value.trim();
  if (!nome) return;
  const lista = getVendedores();
  if (!lista.some(v=>normalizarTexto(v)===normalizarTexto(nome))) lista.push(nome);
  salvarVendedores(lista); input.value="";
}

function removerVendedor(nome) { salvarVendedores(getVendedores().filter(v=>v!==nome)); }

function atualizarVendedoresUI() {
  const ul = elemento("lista-vendedores-config");
  if (!ul) return;
  ul.innerHTML = "";
  getVendedores().forEach(nome => {
    const li = document.createElement("li");
    li.className = "list-group-item d-flex justify-content-between align-items-center";
    li.innerHTML = `<span>${escaparHTML(nome)}</span><button class="btn btn-sm btn-outline-danger">🗑️</button>`;
    li.querySelector("button").onclick = () => removerVendedor(nome);
    ul.appendChild(li);
  });
}

function filtrarVendedores(termo, campoId = "vendedor") {
  const c = elemento(`${campoId}-autocomplete-list`);
  if (!c) return;
  c.innerHTML=""; c.dataset.focusIndex="-1";
  if (!termo.trim()) return c.classList.add("d-none");
  const lista = getVendedores().filter(v=>normalizarTexto(v).startsWith(normalizarTexto(termo)));
  if (!lista.length) return c.classList.add("d-none");
  lista.forEach((nome,i)=>{
    const div=document.createElement("div");
    div.className=`autocomplete-item ${i===0?"active":""}`;
    div.textContent=nome;
    if (campoId === "dav-aberta-vendedor") div.onmousedown=e=>e.preventDefault();
    div.onclick=()=>selecionarVendedor(nome,campoId);
    c.appendChild(div);
  });
  c.dataset.focusIndex="0"; c.classList.remove("d-none");
}

function selecionarVendedor(nome, campoId = "vendedor") {
  const input=elemento(campoId);
  if(input && nome != null) input.value=nome;
  fecharAutocompleteVendedor(campoId);
}

function fecharAutocompleteVendedor(campoId = "vendedor") {
  const c=elemento(`${campoId}-autocomplete-list`);
  if(c){c.innerHTML="";c.classList.add("d-none");c.dataset.focusIndex="-1";}
}

function navegarSugestoesVendedor(event, campoId = "vendedor") {
  const c=elemento(`${campoId}-autocomplete-list`);
  if(!c || c.classList.contains("d-none"))return;
  const itens=[...c.querySelectorAll(".autocomplete-item")];
  if(!itens.length)return;
  let i=Number(c.dataset.focusIndex)||0;
  if(event.key==="ArrowDown"){event.preventDefault();i=(i+1)%itens.length;}
  else if(event.key==="ArrowUp"){event.preventDefault();i=(i-1+itens.length)%itens.length;}
  else if(event.key==="Escape" && campoId==="dav-aberta-vendedor"){event.preventDefault();fecharAutocompleteVendedor(campoId);return;}
  else if(event.key==="Enter"||event.key==="Tab"){
    if(campoId!=="dav-aberta-vendedor" || event.key==="Enter")event.preventDefault();
    selecionarVendedor(itens[i]?.textContent,campoId);return;
  }
  else return;
  c.dataset.focusIndex=String(i);
  itens.forEach((x,k)=>x.classList.toggle("active",k===i));
}

function capitalizarInput(input) {
  if(!input)return;
  const cursor=input.selectionStart;
  input.value=input.value.toLowerCase().split(" ").map((p,i)=>
    i>0&&["de","da","do","das","dos","e"].includes(p)?p:p.charAt(0).toUpperCase()+p.slice(1)).join(" ");
  if(cursor!==null)input.setSelectionRange(cursor,cursor);
}

/* GEOCODIFICAÇÃO E ATRIBUIÇÃO AUTOMÁTICA */
const MAPA_MOTOBOYS_IDS = {
  WELLINGTON:"1",
  ROGERIO:"2",
  GIOVANE:"3",
  DJAVAN:"4"
};

const ZONAS = {
  DJAVAN:[
    [-46.9817997,-22.473275],[-46.966686,-22.4662565],[-46.9610141,-22.4670103],[-46.9565372,-22.4626482],
    [-46.9369425,-22.4547151],[-46.9311429,-22.4480495],[-46.9270126,-22.441778],[-46.9172936,-22.4433534],
    [-46.9151094,-22.4369055],[-46.9414593,-22.4156823],[-46.9317421,-22.4089965],[-46.9319817,-22.4027965],
    [-46.9419198,-22.4002332],[-46.9409088,-22.394763],[-46.946451,-22.3938495],[-46.9454074,-22.3912811],
    [-46.9490169,-22.389865],[-46.9507166,-22.3895798],[-46.9509602,-22.3880156],[-46.9509142,-22.388134],
    [-46.9517556,-22.3872833],[-46.9605581,-22.3942221],[-46.9734807,-22.3905261],[-46.9938642,-22.3952463],
    [-46.9899673,-22.4002729],[-46.9891602,-22.4048233],[-46.9834258,-22.4042429],[-46.9786517,-22.4068908],
    [-46.9886726,-22.434405],[-46.9817997,-22.473275]
  ],
  ROGERIO:[
    [-46.9453842,-22.3912596],[-46.946451,-22.3938495],[-46.9409088,-22.394763],[-46.9419198,-22.4002332],
    [-46.93203,-22.4028362],[-46.9207504,-22.406163],[-46.9151713,-22.4010447],[-46.910279,-22.396997],
    [-46.9033265,-22.3879102],[-46.901964,-22.3817497],[-46.9017389,-22.3760455],[-46.9039062,-22.3745278],
    [-46.9061163,-22.3771372],[-46.9118986,-22.3761832],[-46.9162282,-22.37492],[-46.9252669,-22.3677801],
    [-46.930056,-22.372786],[-46.9355031,-22.3715172],[-46.9361436,-22.3732644],[-46.9421026,-22.3739806],
    [-46.9429481,-22.3760746],[-46.9425491,-22.3786845],[-46.9423995,-22.3801974],[-46.9425932,-22.3814821],
    [-46.9430503,-22.3842796],[-46.9453842,-22.3912596]
  ],
  GIOVANE:[
    [-46.9899867,-22.2699847],[-46.9847433,-22.3067965],[-46.9670621,-22.320454],[-46.9602814,-22.3484796],
    [-46.9679173,-22.356993],[-46.9551523,-22.3630972],[-46.9521505,-22.3603474],[-46.9482189,-22.3576281],
    [-46.9442707,-22.3598507],[-46.9381766,-22.3596125],[-46.9359021,-22.3579059],[-46.9288345,-22.3599847],
    [-46.9225364,-22.3627201],[-46.9099621,-22.3583346],[-46.9070738,-22.3197382],[-46.88903367,-22.3275986],
    [-46.8860451,-22.3148946],[-46.9219654,-22.3124728],[-46.9384879,-22.3192221],[-46.9464703,-22.2879345],
    [-46.9302482,-22.2749092],[-46.9377154,-22.2581493],[-46.9899867,-22.2699847]
  ],
  WELLINGTON:[
    [-46.9375683,-22.3585464],[-46.9439487,-22.3587739],[-46.9478969,-22.3565513],[-46.951748,-22.3592755],
    [-46.9548731,-22.3620601],[-46.9555597,-22.361703],[-46.9615144,-22.3588752],[-46.9677478,-22.3558587],
    [-46.9722968,-22.37095],[-46.9777687,-22.3914859],[-46.9734865,-22.3905534],[-46.9605639,-22.3942494],
    [-46.9517614,-22.3873106],[-46.9509196,-22.388134],[-46.9509656,-22.3890156],[-46.950722,-22.3895798],
    [-46.9490223,-22.389865],[-46.9453859,-22.391276],[-46.9430503,-22.3842746],[-46.9425878,-22.3814771],
    [-46.9423941,-22.3801924],[-46.942511,-22.3789717],[-46.9426826,-22.3775306],[-46.9429856,-22.3761093],
    [-46.9420972,-22.3739756],[-46.9361382,-22.3732594],[-46.9355406,-22.3715519],[-46.9300935,-22.3728207],
    [-46.9253044,-22.3677801],[-46.9162282,-22.37492],[-46.9118986,-22.3761832],[-46.9068293,-22.36964],
    [-46.9061186,-22.367435],[-46.9079077,-22.3656764],[-46.9096833,-22.3572975],[-46.922575,-22.361683],
    [-46.9268444,-22.3551437],[-46.9304873,-22.3560062],[-46.9358802,-22.3568291],[-46.9375683,-22.3585464]
  ]
};

function pontoDentroDoPoligono(ponto,poligono) {
  const x=ponto[0],y=ponto[1];
  let dentro=false;
  for(let i=0,j=poligono.length-1;i<poligono.length;j=i++){
    const xi=poligono[i][0],yi=poligono[i][1],xj=poligono[j][0],yj=poligono[j][1];
    const cruza=yi>y!==yj>y && x<((xj-xi)*(y-yi))/(yj-yi)+xi;
    if(cruza)dentro=!dentro;
  }
  return dentro;
}

async function identificarMotoboyAutomatico() {
  const endereco=valorElemento("endereco").trim();
  const status=elemento("status-geocoding");
  if(!endereco||!status)return;

  const token=GRSControle.inicioGeocode();
  status.textContent="🔍 Identificando rota automaticamente...";
  status.className="form-text text-muted";

  try {
    const resultado=await geocodificarEnderecoMapa(endereco);
    if(!GRSControle.geocodeValido(token,endereco))return;

    if(!resultado){
      if(ultimoErroGeocode){
        status.textContent=`⚠️ Serviço de mapas indisponível (${ultimoErroGeocode}). Aguarde um instante e tente de novo.`;
        status.className="form-text text-warning";
      }else{
        status.textContent="❌ Endereço não localizado no mapa.";
        status.className="form-text text-danger";
      }
      return;
    }

    const ponto=[resultado.lon,resultado.lat];
    const zona=descobrirZona(ponto);

    if(zona&&MAPA_MOTOBOYS_IDS[zona]){
      elemento("motoboy").value=MAPA_MOTOBOYS_IDS[zona];
      status.textContent=`📍 Endereço localizado! Atribuído para ${nomeMotoboy(MAPA_MOTOBOYS_IDS[zona])}.`;
      status.className="form-text text-success fw-bold";
    }else{
      status.textContent="⚠️ Endereço localizado, mas fora das zonas.";
      status.className="form-text text-warning";
    }
  }catch(erro){
    if(!GRSControle.geocodeValido(token,endereco))return;
    console.error(erro);
    status.textContent="⚠️ Não foi possível determinar a rota.";
    status.className="form-text text-muted";
  }finally{GRSControle.fimGeocode(token);}
}

/* MOTOS */
const MOTO_STORAGE_KEY="grs_motos";

function normalizarPlaca(placa) {
  return String(placa||"").toUpperCase().replace(/[^A-Z0-9]/g,"").trim();
}

function criarMotosPadrao() {
  return [
    {id:"moto1",motoboyId:"1",placa:"ABC1D23"},
    {id:"moto2",motoboyId:"2",placa:"ABC2D34"},
    {id:"moto3",motoboyId:"3",placa:"ABC3D45"},
    {id:"moto4",motoboyId:"4",placa:"ABC4D56"},
    {id:"moto5",motoboyId:"reserva",placa:"ABC5D67"}
  ];
}

function normalizarMotos(dados) {
  const padrao=criarMotosPadrao();
  return padrao.map((p,i)=>{
    const m=Array.isArray(dados)?dados[i]:(dados?.[`moto${i+1}`]||dados?.[i]||dados?.[String(i)])||p;
    let motoboyId=String(m.motoboyId||"");
    if(!motoboyId) {
      const achado=Object.entries(nomesMotoboys).find(([,d])=>normalizarTexto(d.nome)===normalizarTexto(m.nome));
      motoboyId=achado?.[0]||(i<4?String(i+1):"reserva");
    }
    if(i===4)motoboyId="reserva"; else if(motoboyId==="reserva")motoboyId=String(i+1); // moto 5 é sempre a reserva
    return {id:`moto${i+1}`,motoboyId,placa:normalizarPlaca(m.placa||p.placa)};
  });
}

function motosParaObjeto() {
  return Object.fromEntries(motos.map(m=>[m.id,{id:m.id,motoboyId:m.motoboyId,placa:normalizarPlaca(m.placa)}]));
}

function carregarMotosLocalmente() {
  try { motos=normalizarMotos(JSON.parse(localStorage.getItem(MOTO_STORAGE_KEY)||"null")); }
  catch { motos=criarMotosPadrao(); }
}

function salvarMotosLocalmente(){localStorage.setItem(MOTO_STORAGE_KEY,JSON.stringify(motos));}
async function salvarMotos(){salvarMotosLocalmente();await dbRefMotos.set(motosParaObjeto());}

function nomeVinculo(m){return m.motoboyId==="reserva"?"Moto reserva":nomeMotoboy(m.motoboyId);}
function ehMotoReserva(m){return m?.motoboyId==="reserva";}

function ordenarLancamentos(lista) {
  return [...lista].sort((a,b)=>String(b.data||"").localeCompare(String(a.data||""))||
    String(b.criado_em||"").localeCompare(String(a.criado_em||"")));
}

function aplicarFiltroMes(lista,mes){return mes?lista.filter(x=>String(x.data||"").substring(0,7)===mes):lista;}

function obterAbastecimentos(motoboyId,mes="") {
  return ordenarLancamentos(aplicarFiltroMes(window.motoLancamentosGlobais.filter(x=>
    x.tipo==="combustivel"&&String(x.motoboyId)===String(motoboyId)),mes));
}

// Combustível: moto comum acompanha o motoboy; a reserva acompanha a PLACA
function obterAbastecimentosMoto(m,mes="") {
  if(!ehMotoReserva(m))return obterAbastecimentos(m.motoboyId,mes);
  const p=normalizarPlaca(m.placa);
  return ordenarLancamentos(aplicarFiltroMes(window.motoLancamentosGlobais.filter(x=>
    x.tipo==="combustivel"&&String(x.motoboyId)==="reserva"&&normalizarPlaca(x.placa)===p),mes));
}

function obterManutencoes(placa,mes="") {
  const p=normalizarPlaca(placa);
  return ordenarLancamentos(aplicarFiltroMes(window.motoLancamentosGlobais.filter(x=>
    x.tipo==="manutencao"&&normalizarPlaca(x.placa)===p),mes));
}

function somar(lista){return lista.reduce((t,x)=>t+numeroSeguro(x.valor),0);}

function calcularMedia(lista) {
  const validos=[...lista].filter(x=>numeroSeguro(x.km)>0&&numeroSeguro(x.litros)>0)
    .sort((a,b)=>numeroSeguro(a.km)-numeroSeguro(b.km));
  let km=0,litros=0,ultima=0;
  for(let i=1;i<validos.length;i++){
    const distancia=numeroSeguro(validos[i].km)-numeroSeguro(validos[i-1].km);
    const l=numeroSeguro(validos[i].litros);
    if(distancia>0&&l>0){km+=distancia;litros+=l;ultima=distancia/l;}
  }
  return {geral:litros?km/litros:0,ultima};
}

function obterKmAtual(m) {
  const valores=[...obterAbastecimentosMoto(m),...obterManutencoes(m.placa)]
    .map(x=>numeroSeguro(x.km)).filter(Boolean);
  return valores.length?Math.max(...valores):0;
}

let frotaDetalheId = null, frotaAba = "resumo";
function dadosFrota(m,mes) {
  const combustiveis=obterAbastecimentosMoto(m,mes), manutencoes=obterManutencoes(m.placa,mes);
  return {m,combustiveis,manutencoes,comb:somar(combustiveis),man:somar(manutencoes),media:calcularMedia(combustiveis),km:obterKmAtual(m)};
}
function periodoFrota(mes) {return mes?`${mes.slice(5,7)}/${mes.slice(0,4)}`:"Todo o histórico";}
function consumoFrota(v){return v?`${v.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})} km/L`:"—";}
function renderizarMotos() {
  const c=elemento("lista-motos"), filtro=elemento("filtro-mes-motos");
  if(!c||!filtro)return;
  if(!filtro.dataset.inicializado){filtro.value=hojeISO().slice(0,7);filtro.dataset.inicializado="1";}
  if(!carregouMotos||!carregouLancamentos){c.innerHTML='<div class="frota-empty">Carregando motos...</div>';return;}
  const mes=filtro.value, dados=motos.map(m=>dadosFrota(m,mes));
  // Totais incluem lançamentos históricos sem vínculo atual, sem contar a mesma despesa duas vezes.
  const periodo=aplicarFiltroMes(window.motoLancamentosGlobais,mes);
  const comb=somar(periodo.filter(x=>x.tipo==="combustivel")), man=somar(periodo.filter(x=>x.tipo==="manutencao"));
  const vinculados=new Set(dados.flatMap(d=>[...d.combustiveis,...d.manutencoes]));
  const outros=periodo.filter(x=>!vinculados.has(x));
  const outrosComb=somar(outros.filter(x=>x.tipo==="combustivel")), outrosMan=somar(outros.filter(x=>x.tipo==="manutencao"));
  elemento("frota-total").textContent=formatarMoeda(comb+man);
  elemento("frota-combustivel").textContent=formatarMoeda(comb);
  elemento("frota-manutencao").textContent=formatarMoeda(man);
  elemento("frota-contagem").textContent=`${motos.filter(m=>!ehMotoReserva(m)).length} vinculadas · ${motos.filter(ehMotoReserva).length} reserva`;
  elemento("frota-periodo").textContent=periodoFrota(mes);
  const placas=elemento("frota-placas"); if(placas)placas.innerHTML=motos.map(m=>`<option value="${escaparHTML(m.placa)}">${escaparHTML(nomeVinculo(m))}</option>`).join("");
  c.innerHTML="";
  dados.forEach((d,index)=>{
    const m=d.m, nome=nomeVinculo(m), col=document.createElement("article");
    const cor=nomesMotoboys[m.motoboyId]?.cor||"#8792a2";
    col.className="frota-card"; col.style.setProperty("--driver-color",/^#[0-9a-f]{3,8}$/i.test(cor)?cor:"#8792a2");
    col.innerHTML=`<div class="frota-card-top"><div class="frota-card-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="18.5" cy="17.5" r="3.5"/><path d="m15 6 3 11M6 17l4-8 5 8H6m3-8H6m9-3h3"/></svg></div><div class="frota-card-name"><h3>${escaparHTML(nome)}</h3><small>${escaparHTML(m.placa)} · ${d.km?d.km.toLocaleString("pt-BR")+" km":"Sem KM"}</small></div><div class="dropdown"><button type="button" class="btn btn-sm btn-outline-secondary" data-bs-toggle="dropdown" aria-label="Ações de ${escaparHTML(nome)}">⋮</button><ul class="dropdown-menu dropdown-menu-end"><li><button class="dropdown-item editar" type="button">Editar vínculo e placa</button></li><li><button class="dropdown-item manutencao" type="button">Lançar manutenção</button></li></ul></div></div>
    <div class="frota-card-metrics"><div><span>Combustível</span><strong>${formatarMoeda(d.comb)}</strong></div><div><span>Manutenção</span><strong>${formatarMoeda(d.man)}</strong></div><div><span>Custo total</span><strong>${formatarMoeda(d.comb+d.man)}</strong></div></div>
    <div class="frota-card-footer"><small>Consumo estimado: <strong>${consumoFrota(d.media.geral)}</strong></small><button type="button" class="frota-link detalhes">Ver detalhes ›</button></div>`;
    col.querySelector(".editar").onclick=()=>editarMoto(index);
    col.querySelector(".manutencao").onclick=()=>abrirModalManutencao(index);
    col.querySelector(".detalhes").onclick=()=>abrirDetalhesMoto(index);
    c.appendChild(col);
  });
  const comparativo=dados.map(d=>({...d,nome:nomeVinculo(d.m)}));
  if(outrosComb||outrosMan)comparativo.push({nome:"Sem vínculo atual",comb:outrosComb,man:outrosMan});
  const max=Math.max(0,...comparativo.map(d=>Math.max(0,d.comb)+Math.max(0,d.man)));
  elemento("frota-grafico").innerHTML=comparativo.map(d=>`<div class="frota-bar-row"><div class="frota-bar-label"><span>${escaparHTML(d.nome)}</span><strong>${formatarMoeda(d.comb+d.man)}</strong></div><div class="frota-bar-track" aria-label="${escaparHTML(d.nome)}: combustível ${formatarMoeda(d.comb)}, manutenção ${formatarMoeda(d.man)}"><span style="width:${max?Math.max(0,d.comb)/max*100:0}%"></span><span style="width:${max?Math.max(0,d.man)/max*100:0}%"></span></div></div>`).join("");
  if(elemento("modalDetalhesMoto")?.classList.contains("show"))renderizarDetalhesMoto();
}
function abrirDetalhesMoto(index){
  const m=motos[index];if(!m)return;frotaDetalheId=m.id;frotaAba="resumo";renderizarDetalhesMoto();
  bootstrap.Modal.getOrCreateInstance(elemento("modalDetalhesMoto")).show();
}
function selecionarAbaFrota(aba){if(!["resumo","manutencao","combustivel"].includes(aba))return;frotaAba=aba;renderizarDetalhesMoto();}
function renderizarDetalhesMoto(){
  const m=motos.find(x=>x.id===frotaDetalheId);if(!m)return;
  const mes=valorElemento("filtro-mes-motos"), d=dadosFrota(m,mes), c=elemento("frota-detalhe-conteudo");
  elemento("frota-detalhe-titulo").textContent=nomeVinculo(m);
  elemento("frota-detalhe-sub").textContent=`${m.placa} · ${d.km?d.km.toLocaleString("pt-BR")+" km":"Sem KM"} · ${periodoFrota(mes)}`;
  document.querySelectorAll("[data-frota-tab]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.frotaTab===frotaAba)));
  if(frotaAba==="resumo"){
    const ultima=d.manutencoes[0];
    c.innerHTML='<div class="frota-detail-grid">'+[["Custo total",formatarMoeda(d.comb+d.man)],["Combustível",formatarMoeda(d.comb)],["Manutenção",formatarMoeda(d.man)],["Consumo estimado",consumoFrota(d.media.geral)],["Último consumo estimado",consumoFrota(d.media.ultima)],["Última manutenção no período",ultima?formatarDataCompleta(ultima.data):"—"]].map(([k,v])=>`<div class="frota-detail-metric"><span>${escaparHTML(k)}</span><strong>${escaparHTML(v)}</strong></div>`).join("")+'</div><p class="frota-muted mt-3 mb-0">O consumo é uma estimativa baseada nos registros de quilometragem e litros.</p>';return;
  }
  const fuel=frotaAba==="combustivel", lista=fuel?d.combustiveis:d.manutencoes;
  c.innerHTML=fuel?'<div class="frota-info">Abastecimentos importados pela planilha · somente consulta</div>':'<div class="frota-info">Manutenções realizadas · vinculadas à placa</div>';
  if(!lista.length){c.insertAdjacentHTML("beforeend",'<div class="frota-empty">Nenhum registro no período selecionado.</div>');return;}
  lista.forEach(x=>{
    const card=document.createElement("div");card.className="frota-record";
    const info=fuel?`${numeroSeguro(x.litros).toLocaleString("pt-BR")} L · ${numeroSeguro(x.km).toLocaleString("pt-BR")} km`:`${numeroSeguro(x.km).toLocaleString("pt-BR")} km`;
    card.innerHTML=`<div><strong>${escaparHTML(fuel?formatarDataCompleta(x.data):x.descricao||"Manutenção")}</strong><p>${escaparHTML(fuel?info:formatarDataCompleta(x.data)+" · "+info)}</p>${x.observacao?`<p>${escaparHTML(x.observacao)}</p>`:""}</div><div class="frota-record-right"><strong>${formatarMoeda(x.valor)}</strong>${fuel?"":'<div><button class="btn btn-sm btn-outline-danger mt-2" type="button">Excluir</button></div>'}</div>`;
    if(!fuel)card.querySelector("button").onclick=async e=>{const key=x.firebaseKey||x.id;if(!key||!confirm("Excluir esta manutenção?"))return;const btn=e.currentTarget;btn.disabled=true;try{await excluirLancamentoManutencaoFrota(key);}catch(err){console.error(err);alert("Não foi possível excluir a manutenção.");btn.disabled=false;}};
    c.appendChild(card);
  });
}
async function excluirLancamentoManutencaoFrota(key){
  // Revalida o tipo atual antes de remover: abastecimentos permanecem somente leitura.
  const item=window.motoLancamentosGlobais.find(x=>String(x.firebaseKey||x.id)===String(key));
  if(!item||item.tipo!=="manutencao")return;
  await dbRefMotoLancamentos.child(String(key)).remove();exibirToastConfirmacao("✅ Lançamento excluído!");
}

function editarMoto(index) {
  const m=motos[index]; if(!m)return;
  const reserva=ehMotoReserva(m);
  const sel=elemento("moto-editar-motoboy");
  elemento("moto-editar-index").value=index;
  if(reserva){
    sel.innerHTML=`<option value="reserva" selected>Moto reserva (fixa)</option>`;
    sel.value="reserva"; sel.disabled=true;
    elemento("moto-editar-aviso").textContent="A moto reserva não tem motoboy fixo. Combustível e manutenção são lançados pela placa dela.";
  }else{
    sel.innerHTML=opcoesMotoboysHTML(false,m.motoboyId);
    sel.value=m.motoboyId; sel.disabled=false;
    elemento("moto-editar-aviso").textContent="Combustível acompanha o motoboy. Manutenção acompanha a placa.";
  }
  elemento("moto-editar-placa").value=m.placa;
  bootstrap.Modal.getOrCreateInstance(elemento("modalEditarMoto")).show();
}

async function salvarEdicaoMoto() {
  const index=numeroSeguro(valorElemento("moto-editar-index"),-1);
  const m=motos[index]; if(!m)return;
  const reserva=ehMotoReserva(m);
  const motoboyId=reserva?"reserva":valorElemento("moto-editar-motoboy");
  const placa=normalizarPlaca(valorElemento("moto-editar-placa"));
  if(!placa)return alert("Informe a placa.");
  if(!reserva&&!nomesMotoboys[motoboyId])return alert("Selecione o motoboy.");
  if(!reserva&&motos.some((x,i)=>i!==index&&x.motoboyId===motoboyId))return alert("Este motoboy já está em outro card.");
  m.motoboyId=motoboyId;m.placa=placa;
  await salvarMotos();
  bootstrap.Modal.getOrCreateInstance(elemento("modalEditarMoto")).hide();
  exibirToastConfirmacao("✅ Moto atualizada!");
}

function abrirModalManutencao(index=-1) {
  const m=motos[index];
  elemento("manutencao-card-index").value=index;
  elemento("manutencao-placa").value=m?.placa||"";
  elemento("manutencao-placa").readOnly=ehMotoReserva(m); // reserva: sempre a placa dela
  elemento("manutencao-data").value=hojeISO();
  elemento("manutencao-valor").value="";
  elemento("manutencao-descricao").value="";
  elemento("manutencao-observacao").value="";
  elemento("manutencao-km").value=m?obterKmAtual(m)||"":"";
  bootstrap.Modal.getOrCreateInstance(elemento("modalManutencao")).show();
}

async function salvarManutencao() {
  const placa=normalizarPlaca(valorElemento("manutencao-placa"));
  const valor=numeroSeguro(valorElemento("manutencao-valor"));
  const descricao=valorElemento("manutencao-descricao").trim();
  if(!placa||valor<=0||!descricao)return alert("Preencha placa, valor e descrição.");
  const ref=dbRefMotoLancamentos.push();
  await ref.set({
    id:ref.key,tipo:"manutencao",placa,data:valorElemento("manutencao-data")||hojeISO(),valor,descricao,
    km:numeroSeguro(valorElemento("manutencao-km")),observacao:valorElemento("manutencao-observacao").trim(),
    origem:"manual",criado_em:new Date().toISOString()
  });
  bootstrap.Modal.getOrCreateInstance(elemento("modalManutencao")).hide();
  exibirToastConfirmacao("✅ Manutenção salva!");
}

/* ZONAS (KML) + MAPA DO ENDEREÇO */
const ZONAS_STORAGE_KEY = "grs_zonas_kml";
const ZONA_CORES = { DJAVAN: "#6f42c1", ROGERIO: "#198754", GIOVANE: "#fd7e14", WELLINGTON: "#0d6efd" };
const KML_TAMANHO_MAX = 5 * 1024 * 1024;

const normalizarNomeZona = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase();
const escaparHTMLZona = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Formato interno: { CHAVE: [ anel, anel, ... ] }, cada anel = [[lon,lat], ...]
function zonasPadrao() {
  return Object.fromEntries(Object.entries(ZONAS).map(([nome, anel]) => [nome, [anel]]));
}

function validarZonas(obj) {
  if (!obj || typeof obj !== "object") return null;
  const limpo = {};
  for (const [chave, aneis] of Object.entries(obj)) {
    if (!MAPA_MOTOBOYS_IDS[chave] || !Array.isArray(aneis)) continue;
    const ok = aneis.filter(a => Array.isArray(a) && a.length >= 3 &&
      a.every(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])));
    if (ok.length) limpo[chave] = ok;
  }
  return Object.keys(limpo).length ? limpo : null;
}

function lerZonasSalvas() {
  try {
    const d = JSON.parse(localStorage.getItem(ZONAS_STORAGE_KEY) || "null");
    const zonas = validarZonas(d?.zonas);
    return zonas ? { ...d, zonas } : null;
  } catch (_) { return null; }
}

function zonasAtivas() {
  const folga = window.GRSFolgas?.zonas();
  return folga ?? (lerZonasSalvas()?.zonas || zonasPadrao());
}

// ponto = [lon, lat] -> chave da zona (ex.: "DJAVAN") ou null
function descobrirZona(ponto) {
  for (const [nome, aneis] of Object.entries(zonasAtivas())) {
    if (aneis.some(anel => pontoDentroDoPoligono(ponto, anel))) return nome;
  }
  return null;
}

function resolverNomeZona(nome) {
  const n = normalizarNomeZona(nome);
  if (!n) return null;
  for (const [chave, id] of Object.entries(MAPA_MOTOBOYS_IDS)) {
    if (normalizarNomeZona(chave) === n || normalizarNomeZona(nomeMotoboy(id)) === n) return chave;
  }
  return null;
}

function lerCoordenadasKML(texto) {
  const pontos = String(texto || "").trim().split(/\s+/).filter(Boolean).map(t => t.split(",").map(Number));
  if (pontos.length < 3) return null;
  for (const p of pontos) {
    if (p.length < 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1]) || Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90) return null;
  }
  return pontos.map(p => [p[0], p[1]]); // descarta a altitude
}

function lerKML(texto) {
  const doc = new DOMParser().parseFromString(texto, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("O arquivo não é um KML válido (XML com erro).");
  const zonas = {};
  const ignorados = new Set();
  let poligonos = 0;
  for (const pm of doc.getElementsByTagName("Placemark")) {
    const poligonosPm = pm.getElementsByTagName("Polygon");
    if (!poligonosPm.length) continue; // pinos e linhas são ignorados
    const nome = ([...pm.children].find(c => c.localName === "name")?.textContent || "").trim();
    const chave = resolverNomeZona(nome);
    if (!chave) { ignorados.add(nome || "(sem nome)"); continue; }
    for (const pg of poligonosPm) {
      const bruto = pg.getElementsByTagName("outerBoundaryIs")[0]?.getElementsByTagName("coordinates")[0]?.textContent;
      const anel = lerCoordenadasKML(bruto);
      if (!anel) continue;
      (zonas[chave] ||= []).push(anel);
      poligonos++;
    }
  }
  if (!poligonos) {
    throw new Error("Nenhum polígono com nome válido foi encontrado. Confira as regras abaixo (o nome de cada polígono precisa ser o do motoboy).");
  }
  return { zonas, ignorados: [...ignorados], poligonos };
}

function definirStatusKML(html, tipo) {
  const el = elemento("status-kml-zonas");
  if (!el) return;
  el.className = `form-text mt-2 fw-bold ${tipo === "erro" ? "text-danger" : tipo === "ok" ? "text-success" : "text-warning"}`;
  el.innerHTML = html;
}

async function importarKMLZonas() {
  const input = elemento("arquivo-kml-zonas");
  const file = input?.files?.[0];
  if (!file) return definirStatusKML("❌ Selecione um arquivo .kml primeiro.", "erro");
  if (/\.kmz$/i.test(file.name)) return definirStatusKML("❌ KMZ não é aceito. Exporte como <b>.KML</b> (veja as regras abaixo).", "erro");
  if (!/\.kml$/i.test(file.name)) return definirStatusKML("❌ O arquivo precisa ter a extensão .kml", "erro");
  if (file.size > KML_TAMANHO_MAX) return definirStatusKML("❌ Arquivo muito grande (máx. 5 MB).", "erro");

  try {
    const r = lerKML(await file.text());
    const zonas = validarZonas(r.zonas);
    if (!zonas) throw new Error("O KML não gerou nenhuma zona válida.");
    localStorage.setItem(ZONAS_STORAGE_KEY, JSON.stringify({ nomeArquivo: file.name, importadoEm: new Date().toISOString(), zonas }));
    input.value = "";
    renderizarStatusZonas();

    const faltando = Object.keys(MAPA_MOTOBOYS_IDS).filter(c => !zonas[c]).map(c => nomeMotoboy(MAPA_MOTOBOYS_IDS[c]));
    let msg = `✅ ${r.poligonos} polígono(s) importado(s) em ${Object.keys(zonas).length} zona(s).`;
    let tipo = "ok";
    if (faltando.length) { msg += `<br>⚠️ Sem zona no arquivo: ${faltando.map(escaparHTMLZona).join(", ")} (não serão atribuídos automaticamente).`; tipo = "aviso"; }
    if (r.ignorados.length) { msg += `<br>⚠️ Ignorados (nome não reconhecido): ${r.ignorados.map(escaparHTMLZona).join(", ")}.`; tipo = "aviso"; }
    definirStatusKML(msg, tipo);
    exibirToastConfirmacao("✅ Zonas atualizadas!");
  } catch (e) {
    definirStatusKML(`❌ ${escaparHTMLZona(e.message || "Não foi possível ler o arquivo.")} As zonas atuais foram mantidas.`, "erro");
  }
}

function restaurarZonasPadrao() {
  if (!lerZonasSalvas()) return definirStatusKML("ℹ️ Já está usando as zonas originais do sistema.", "ok");
  if (!confirm("Voltar para as zonas originais do sistema? O KML importado neste navegador será removido.")) return;
  localStorage.removeItem(ZONAS_STORAGE_KEY);
  renderizarStatusZonas();
  definirStatusKML("✅ Zonas originais restauradas.", "ok");
}

function renderizarStatusZonas() {
  const el = elemento("info-zonas-ativas");
  if (!el) return;
  const salvo = lerZonasSalvas();
  const zonas = salvo?.zonas || zonasPadrao();
  const origem = salvo
    ? `📄 <b>${escaparHTMLZona(salvo.nomeArquivo || "KML importado")}</b> <span class="text-muted">(importado em ${new Date(salvo.importadoEm).toLocaleString("pt-BR")})</span>`
    : "🏠 <b>Zonas originais do sistema</b>";
  const linhas = Object.keys(MAPA_MOTOBOYS_IDS).map(chave => {
    const aneis = zonas[chave];
    const nome = escaparHTMLZona(nomeMotoboy(MAPA_MOTOBOYS_IDS[chave]));
    return `<div class="d-flex align-items-center gap-2 small">
      <span class="dot" style="background:${ZONA_CORES[chave] || "#888"}"></span>
      <span class="fw-bold">${nome}</span>
      <span class="text-muted ms-auto">${aneis ? `${aneis.length} área(s)` : "⚠️ sem zona"}</span>
    </div>`;
  }).join("");
  el.innerHTML = `<div class="mb-2 small">${origem}</div><div class="vstack gap-1">${linhas}</div>`;
}

function inicializarConfigZonas() {
  window.GRSFolgas?.iniciar();
  renderizarStatusZonas();
  inicializarFundoMapa();
  elemento("modalConfiguracoes")?.addEventListener("show.bs.modal", renderizarStatusZonas);
}

// Geocodificação única (rota automática + mapa): provedores em cadeia, cache e sem buscas duplicadas
const GEO_PROVEDORES = [
  {
    nome: "Photon", intervalo: 300,
    url: q => `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=1&lat=-22.37&lon=-46.94`,
    extrair: d => { const c = d?.features?.[0]?.geometry?.coordinates; return c ? { lat: Number(c[1]), lon: Number(c[0]) } : null; }
  },
  {
    nome: "Nominatim", intervalo: 1100,
    url: q => `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(q)}&limit=1`,
    extrair: d => Array.isArray(d) && d.length ? { lat: Number(d[0].lat), lon: Number(d[0].lon) } : null
  }
];
const cacheGeocode = new Map();
const geocodeEmAndamento = new Map();
const geoProvedoresFora = new Set();
const geoUltimaRequisicao = {};
let ultimoErroGeocode = "";

async function consultarProvedorGeo(p, consulta) {
  const espera = p.intervalo - (Date.now() - (geoUltimaRequisicao[p.nome] || 0));
  if (espera > 0) await new Promise(r => setTimeout(r, espera));
  geoUltimaRequisicao[p.nome] = Date.now();
  const resp = await fetch(p.url(consulta));
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const ponto = p.extrair(await resp.json());
  return ponto && Number.isFinite(ponto.lat) && Number.isFinite(ponto.lon) ? ponto : null;
}

async function buscarCoordenadasEndereco(endereco) {
  const limpo = endereco
    .replace(/^r\.?\s+/i, "Rua ")
    .replace(/^av\.?\s+/i, "Avenida ")
    .replace(/^al\.\s+/i, "Alameda ")
    .replace(/^pç\.\s+/i, "Praça ");
  const consultas = [
    `${limpo}, Mogi Guaçu, SP, Brasil`,
    `${limpo}, Mogi Mirim, SP, Brasil`,
    `${endereco}, Mogi Guaçu, SP, Brasil`,
    `${endereco}, SP, Brasil`
  ];
  for (const consulta of consultas) {
    for (const p of GEO_PROVEDORES) {
      if (geoProvedoresFora.has(p.nome)) continue;
      try {
        const r = await consultarProvedorGeo(p, consulta);
        if (r) return r;
      } catch (e) {
        // falha de rede/CORS/bloqueio: não insiste neste provedor até a próxima busca
        geoProvedoresFora.add(p.nome);
        ultimoErroGeocode = `${p.nome}: ${e.message === "Failed to fetch" ? "bloqueado ou sem conexão" : e.message}`;
        console.warn("Geocodificação falhou:", p.nome, e);
      }
    }
  }
  return null;
}

async function geocodificarEnderecoMapa(endereco) {
  const chave = endereco.trim().toLowerCase();
  if (cacheGeocode.has(chave)) return cacheGeocode.get(chave);
  if (geocodeEmAndamento.has(chave)) return geocodeEmAndamento.get(chave);
  ultimoErroGeocode = "";
  if (geoProvedoresFora.size >= GEO_PROVEDORES.length) geoProvedoresFora.clear();
  const promessa = buscarCoordenadasEndereco(endereco.trim()).then(r => {
    if (r) cacheGeocode.set(chave, r);
    return r;
  }).finally(() => geocodeEmAndamento.delete(chave));
  geocodeEmAndamento.set(chave, promessa);
  return promessa;
}

/* Fundo do mapa (provedor configurável) */
const TILES_PROVEDOR_KEY = "grs_mapa_provedor";
const TILES_CHAVE_KEY = "grs_mapa_chave";

function obterConfigTiles() {
  let provedor = "esri", chave = "";
  try {
    provedor = localStorage.getItem(TILES_PROVEDOR_KEY) || "esri";
    chave = (localStorage.getItem(TILES_CHAVE_KEY) || "").trim();
  } catch (_) { /* usa o padrão */ }
  if (provedor !== "esri" && !chave) provedor = "esri"; // sem chave -> volta pro padrão
  return { provedor, chave };
}

function montarTiles(escuro) {
  const { provedor, chave } = obterConfigTiles();
  if (provedor === "maptiler") {
    return { url: `https://api.maptiler.com/maps/${escuro ? "streets-v2-dark" : "streets-v2"}/256/{z}/{x}/{y}.png?key=${encodeURIComponent(chave)}`,
      opcoes: { maxZoom: 19, attribution: "&copy; MapTiler &copy; OpenStreetMap contributors" }, inverter: false };
  }
  if (provedor === "geoapify") {
    return { url: `https://maps.geoapify.com/v1/tile/${escuro ? "dark-matter" : "osm-bright"}/{z}/{x}/{y}.png?apiKey=${encodeURIComponent(chave)}`,
      opcoes: { maxZoom: 19, attribution: "Powered by Geoapify &copy; OpenMapTiles &copy; OpenStreetMap contributors" }, inverter: false };
  }
  // Esri: sem chave e sem versão escura (no tema escuro o mapa é invertido por filtro)
  return { url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
    opcoes: { maxZoom: 19, attribution: "Tiles &copy; Esri" }, inverter: escuro };
}

function salvarFundoMapa() {
  const prov = elemento("config-mapa-provedor")?.value || "esri";
  const chave = (elemento("config-mapa-chave")?.value || "").trim();
  const st = elemento("status-fundo-mapa");
  if (st) st.className = "form-text mt-2 fw-bold";
  if (prov !== "esri" && !chave) {
    if (st) { st.classList.add("text-danger"); st.textContent = "❌ Esse provedor precisa de uma chave. Cole a chave ou escolha o Esri."; }
    return;
  }
  localStorage.setItem(TILES_PROVEDOR_KEY, prov);
  localStorage.setItem(TILES_CHAVE_KEY, prov === "esri" ? "" : chave);
  camadaTilesMapa?.remove();
  camadaTilesMapa = null; // força recriar com o novo provedor
  if (st) { st.classList.add("text-success"); st.textContent = "✅ Fundo do mapa salvo!"; }
}

function inicializarFundoMapa() {
  const { provedor, chave } = obterConfigTiles();
  const sel = elemento("config-mapa-provedor"), inp = elemento("config-mapa-chave");
  if (sel) sel.value = provedor;
  if (inp) inp.value = chave;
}

/* Modal do mapa (Leaflet) */
let mapaLeaflet = null, camadaTilesMapa = null, temaTilesMapa = null, camadaZonasMapa = null, marcadorMapa = null, marcadorFarmaciaMapa = null, pontoMapaAtual = null, tokenMapaDistancia = 0;
const FARMACIA_ENDERECO_MAPA = "R José Alvarenga 66, Mogi Guaçu, SP";
const CACHE_DISTANCIA_MAPA_KEY = "grs_cache_distancia_mapa_v1";

function iconePinMapa() {
  const svg = `<svg viewBox="0 0 32 42" width="32" height="42" xmlns="http://www.w3.org/2000/svg"><path d="M16 0C7.2 0 0 7 0 15.7 0 27 16 42 16 42s16-15 16-26.300C32 7 24.800 0 16 0z" fill="#dc3545" stroke="#fff" stroke-width="2"/><circle cx="16" cy="15.500" r="6" fill="#fff"/></svg>`;
  return L.divIcon({ className: "pin-mapa", html: svg, iconSize: [32, 42], iconAnchor: [16, 42] });
}

function iconePinFarmaciaMapa() {
  const svg = `<svg viewBox="0 0 28 36" width="28" height="36" xmlns="http://www.w3.org/2000/svg"><path d="M14 0C6.3 0 0 6.2 0 13.9 0 23.7 14 36 14 36s14-12.3 14-22.1C28 6.2 21.7 0 14 0z" fill="#4f8ef7" fill-opacity="0.92" stroke="#ffffff" stroke-width="2"/><path d="M14 7.2c.9 0 1.6.7 1.6 1.6v3.6h3.6c.9 0 1.6.7 1.6 1.6s-.7 1.6-1.6 1.6h-3.6v3.6c0 .9-.7 1.6-1.6 1.6s-1.6-.7-1.6-1.6v-3.6H8.8c-.9 0-1.6-.7-1.6-1.6s.7-1.6 1.6-1.6h3.6V8.8c0-.9.7-1.6 1.6-1.6z" fill="#fff"/></svg>`;
  return L.divIcon({ className: "pin-mapa-farmacia", html: svg, iconSize: [28, 36], iconAnchor: [14, 36] });
}

function atualizarDistanciaMapaInfo(texto, detalhe = "") {
  const el = elemento("mapa-distancia-info");
  if (!el) return;
  if (detalhe) el.innerHTML = `📏 ${texto} <small>${detalhe}</small>`;
  else el.textContent = `📏 ${texto}`;
}

function formatarKmMapa(km) {
  if (!Number.isFinite(km)) return "—";
  return `${km < 10 ? km.toFixed(1) : km.toFixed(0)}`.replace('.', ',') + " km";
}

function distanciaLinhaRetaKm(a, b) {
  const rad = g => g * Math.PI / 180;
  const R = 6371;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const lat1 = rad(a.lat);
  const lat2 = rad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function lerCacheDistanciaMapa() {
  try { return JSON.parse(localStorage.getItem(CACHE_DISTANCIA_MAPA_KEY) || "{}"); }
  catch { return {}; }
}

function salvarCacheDistanciaMapa(cache) {
  try { localStorage.setItem(CACHE_DISTANCIA_MAPA_KEY, JSON.stringify(cache)); }
  catch {}
}

function chaveDistanciaMapa(origem, destino) {
  const norm = p => `${Number(p.lat).toFixed(5)},${Number(p.lon).toFixed(5)}`;
  return `${norm(origem)}>${norm(destino)}`;
}

async function obterPontoFarmaciaMapa() {
  return await geocodificarEnderecoMapa(FARMACIA_ENDERECO_MAPA);
}

async function obterDistanciaViariaKm(origem, destino) {
  const chave = chaveDistanciaMapa(origem, destino);
  const cache = lerCacheDistanciaMapa();
  if (Number.isFinite(cache[chave])) return cache[chave];
  const url = `https://router.project-osrm.org/route/v1/driving/${origem.lon},${origem.lat};${destino.lon},${destino.lat}?overview=false`;
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 2400) : null;
  try {
    const resp = await fetch(url, { signal: controller?.signal, headers: { Accept: "application/json" } });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    const metros = Number(data?.routes?.[0]?.distance);
    if (!Number.isFinite(metros)) throw new Error("sem distancia");
    const km = metros / 1000;
    cache[chave] = km;
    salvarCacheDistanciaMapa(cache);
    return km;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function atualizarDistanciaMapa(origemToken, destinoAtual, farmacia) {
  if (origemToken !== tokenMapaDistancia || !destinoAtual || !pontoMapaAtual) return;
  if (!farmacia) {
    atualizarDistanciaMapaInfo("Distância até a farmácia indisponível");
    return;
  }
  try {
    const kmVia = await obterDistanciaViariaKm(farmacia, destinoAtual);
    if (origemToken !== tokenMapaDistancia) return;
    atualizarDistanciaMapaInfo(`Distância até a farmácia: ${formatarKmMapa(kmVia)}`, "pelas vias");
  } catch {
    if (origemToken !== tokenMapaDistancia) return;
    const kmReta = distanciaLinhaRetaKm(farmacia, destinoAtual);
    atualizarDistanciaMapaInfo(`Distância até a farmácia: ${formatarKmMapa(kmReta)}`, "aprox. em linha reta");
  }
}

async function desenharMapaEndereco() {
  if (!pontoMapaAtual || !window.L) return;
  const { lat, lon, zona } = pontoMapaAtual;
  const destinoAtual = { lat, lon };
  const meuToken = ++tokenMapaDistancia;
  if (!mapaLeaflet) {
    mapaLeaflet = L.map("mapa-leaflet");
  }
  const escuro = document.documentElement.getAttribute("data-theme") === "dark";
  if (!camadaTilesMapa || temaTilesMapa !== escuro) {
    camadaTilesMapa?.remove();
    const t = montarTiles(escuro);
    camadaTilesMapa = L.tileLayer(t.url, t.opcoes).addTo(mapaLeaflet);
    const cont = camadaTilesMapa.getContainer();
    if (cont) cont.style.filter = t.inverter ? "invert(1) hue-rotate(180deg) brightness(.92) contrast(.9)" : "";
    let avisou = false;
    camadaTilesMapa.on("tileerror", () => {
      if (avisou) return;
      avisou = true;
      exibirToastConfirmacao("⚠️ O fundo do mapa não carregou. Confira o provedor/chave em Configurações → Zonas.");
    });
    temaTilesMapa = escuro;
  }
  mapaLeaflet.invalidateSize();
  camadaZonasMapa?.remove();
  camadaZonasMapa = L.featureGroup().addTo(mapaLeaflet);
  for (const [chave, aneis] of Object.entries(zonasAtivas())) {
    const cor = ZONA_CORES[chave] || "#888";
    const destaque = chave === zona;
    for (const anel of aneis) {
      L.polygon(anel.map(([x, y]) => [y, x]), { color: cor, weight: destaque ? 3 : 2, fillColor: cor, fillOpacity: destaque ? 0.3 : 0.12 })
        .bindTooltip(nomeMotoboy(MAPA_MOTOBOYS_IDS[chave]), { sticky: true })
        .addTo(camadaZonasMapa);
    }
  }
  marcadorMapa?.remove();
  marcadorMapa = L.marker([lat, lon], { icon: iconePinMapa() }).addTo(mapaLeaflet);
  marcadorFarmaciaMapa?.remove();
  marcadorFarmaciaMapa = null;
  mapaLeaflet.setView([lat, lon], 17);
  atualizarDistanciaMapaInfo("Distância até a farmácia: calculando...");
  let farmacia = null;
  try { farmacia = await obterPontoFarmaciaMapa(); } catch {}
  if (meuToken !== tokenMapaDistancia) return;
  try {
    if (farmacia) {
      marcadorFarmaciaMapa = L.marker([farmacia.lat, farmacia.lon], { icon: iconePinFarmaciaMapa(), keyboard: false, zIndexOffset: -200 }).addTo(mapaLeaflet);
      marcadorFarmaciaMapa.bindTooltip("Farmácia", { sticky: true, direction: "top" });
      const bounds = L.latLngBounds([[lat, lon], [farmacia.lat, farmacia.lon]]);
      if (bounds.isValid()) {
        mapaLeaflet.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
      }
    }
  } catch {}
  await atualizarDistanciaMapa(meuToken, destinoAtual, farmacia);
}

function centralizarMapaEndereco() {
  if (mapaLeaflet && pontoMapaAtual) mapaLeaflet.setView([pontoMapaAtual.lat, pontoMapaAtual.lon], 17);
}

function verTodasZonasMapa() {
  if (!mapaLeaflet || !camadaZonasMapa) return;
  const b = camadaZonasMapa.getBounds();
  if (b.isValid()) mapaLeaflet.fitBounds(b, { padding: [20, 20] });
}

function mostrarModalMapa(endereco, ponto) {
  const zona = descobrirZona([ponto.lon, ponto.lat]);
  pontoMapaAtual = { ...ponto, zona };
  elemento("mapa-endereco-texto").textContent = endereco;
  const info = elemento("mapa-zona-info");
  if (zona) {
    info.className = "badge text-bg-success fs-6";
    info.textContent = `📍 Zona de ${nomeMotoboy(MAPA_MOTOBOYS_IDS[zona])}`;
  } else {
    info.className = "badge text-bg-warning fs-6";
    info.textContent = "⚠️ Fora das zonas cadastradas";
  }
  atualizarDistanciaMapaInfo("Distância até a farmácia: calculando...");
  elemento("mapa-link-google").href = `https://www.google.com/maps/search/?api=1&query=${ponto.lat},${ponto.lon}`;
  const el = elemento("modalMapaEndereco");
  el.addEventListener("shown.bs.modal", () => { desenharMapaEndereco(); }, { once: true });
  el.addEventListener("hidden.bs.modal", () => { tokenMapaDistancia++; }, { once: true });
  bootstrap.Modal.getOrCreateInstance(el).show();
}

async function buscarEnderecoNoMapa(idInput = "endereco", btn = null) {
  const campo = elemento(idInput);
  const endereco = (campo?.value || "").trim();
  if (!endereco) {
    exibirToastConfirmacao("⚠️ Digite o endereço antes de buscar no mapa.");
    campo?.focus();
    return;
  }
  const textoOriginal = btn?.textContent;
  if (btn) { btn.disabled = true; btn.textContent = "⏳"; }
  try {
    const [,ponto] = await Promise.all([GRSPerformance.leaflet(),geocodificarEnderecoMapa(endereco)]);
    if ((campo?.value || '').trim()!==endereco) return;
    if (!ponto) { exibirToastConfirmacao("❌ Endereço não localizado no mapa."); return; }
    mostrarModalMapa(endereco, ponto);
  } catch(erro) {
    exibirToastConfirmacao("❌ Não foi possível carregar o mapa. Tente novamente.");
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = textoOriginal; }
  }
}

/* TEMA */
function aplicarTemaEscuro(ativo) {
  document.documentElement.toggleAttribute("data-theme",ativo);
  if(ativo)document.documentElement.setAttribute("data-theme","dark");
  localStorage.setItem("grs_tema",ativo?"dark":"light");
}

function inicializarTema() {
  const t=elemento("themeToggle");
  if (!t) return;
  t.checked=localStorage.getItem("grs_tema")==="dark";
  t.onchange=()=>aplicarTemaEscuro(t.checked);
}

/* NAVEGAÇÃO */
function atualizarModuloGRS(modulo){
 const p=new URLSearchParams(location.search),v=p.get('view'),m=p.get('m');
 if(modulo==='entregas'){
   if(v==='conferencia')return renderizarConferencia();
   if(['motos','avisos','ocorrencias','davs-abertas'].includes(v))return;
   if(m)return renderizarListaMotoboy(m);
   return renderizarListaAdmin();
 }
 if(v!==modulo)return;
 if(v==='avisos')return renderizarAvisos();
 if(v==='ocorrencias')return renderizarOcorrencias();
 if(v==='motos')return renderizarMotos();
 if(v==='davs-abertas')return renderizarDavsAbertas();
}
function renderizarListas() {
  const p=new URLSearchParams(location.search);
  const view=p.get("view"),motoboy=p.get("m");
  document.querySelectorAll("#sidebar-nav .nav-link").forEach(x=>x.classList.remove("active"));
  ["view-admin","view-motoboy","view-conferencia","view-avisos","view-ocorrencias","view-motos","view-davs-abertas"].forEach(id=>elemento(id)?.classList.add("d-none"));

  if(view==="motos"){elemento("nav-motos")?.classList.add("active");elemento("view-motos").classList.remove("d-none");return renderizarMotos();}
  if(view==="davs-abertas"){elemento("nav-davs-abertas")?.classList.add("active");elemento("view-davs-abertas").classList.remove("d-none");return renderizarDavsAbertas();}
  if(view==="avisos"){elemento("nav-avisos")?.classList.add("active");elemento("view-avisos").classList.remove("d-none");return renderizarAvisos();}
  if(view==="ocorrencias"){elemento("nav-ocorrencias")?.classList.add("active");elemento("view-ocorrencias").classList.remove("d-none");return renderizarOcorrencias();}
  if(view==="conferencia"){elemento("nav-conferencia")?.classList.add("active");elemento("view-conferencia").classList.remove("d-none");return renderizarConferencia();}
  if(motoboy){elemento(`nav-m${motoboy}`)?.classList.add("active");elemento("view-motoboy").classList.remove("d-none");return renderizarListaMotoboy(motoboy);}
  elemento("nav-admin")?.classList.add("active");elemento("view-admin").classList.remove("d-none");renderizarListaAdmin();
}

function inicializarNavegacao() {
  document.querySelectorAll('#sidebar-nav a[href^="index.html"]').forEach(a=>a.onclick=e=>{
    e.preventDefault();const u=new URL(a.href,location.href);history.pushState({},"",u.pathname+u.search);renderizarListas();
  });
  addEventListener("popstate",renderizarListas);
}

/* XLSX */
function exportarXLSX() {
  const p=new URLSearchParams(location.search),motoboy=p.get("m");
  const filtro=motoboy?valorElemento("filtro-data-motoboy"):valorElemento("filtro-data-admin");
  const lista=motoboy?filtrarEntregasMotoboy(motoboy):GRSControle.filtradas();
  if(!lista.length)return GRSControle.aviso("Nenhuma entrega","Não há entregas para exportar com os filtros atuais.");
  const dados=lista.map(e=>({"Data":obterDataEntregaISO(e),"Data da operação":dataOperacaoEntrega(e),"Tentativas":GRSHistorico.tentativa(e),"DAV":e.dav,"Vendedor":e.vendedor,"Cliente":e.cliente,
    "Endereço":e.endereco,"Valor":numeroSeguro(e.valor),"Pagamento":e.pagamento,
    "Motoboy":nomeMotoboy(e.motoboy),"Status":e.status,"Observações":e.observacoes||""}));
  return GRSPerformance.exclusive('exportar-entregas',async()=>{
    try{await GRSPerformance.xlsx();const ws=XLSX.utils.json_to_sheet(dados),wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,ws,"Entregas");XLSX.writeFile(wb,`GRS_Entregas_${filtro||"todas"}.xlsx`);}
    catch(e){GRSControle.aviso('Exportação indisponível',e.message);}
  });
}

function exportarDavsAbertasXLSX() {
  const lista=davsAbertasFiltradas();
  if(!lista.length)return alert("Não há DAV's abertas para exportar.");
  const textoSituacao=s=>SITUACOES_DAV[s]||"Sem Situação";
  const sufixoVendedor=valorElemento("filtro-vendedor-dav");
  const sufixoSituacao=valorElemento("filtro-situacao-dav");
  const sufixoFiltro=[sufixoVendedor,sufixoSituacao].filter(Boolean).join("_");
  const dados=lista.map(d=>({"Comanda":textoSeguro(d.comanda),"Cliente":textoSeguro(d.cliente),
    "Operador":textoSeguro(d.vendedor),"Situação":textoSituacao(d.situacao),
    "Data":formatarDataCompleta(d.data),"Valor R$":numeroSeguro(d.valor)}));
  const diaExportacao=hojeISO();
  return GRSPerformance.exclusive('exportar-davs',async()=>{try{await GRSPerformance.xlsx();
  const ws=XLSX.utils.json_to_sheet(dados),wb=XLSX.utils.book_new();
  ws["!cols"]=[{wch:10},{wch:32},{wch:16},{wch:26},{wch:12},{wch:12}];
  XLSX.utils.book_append_sheet(wb,ws,"DAVs Abertas");
  XLSX.writeFile(wb,`GRS_DAVs_Abertas_${sufixoFiltro?`${sufixoFiltro}_`:""}${diaExportacao}.xlsx`);
  }catch(e){alert(e.message);}});
}

/* EVENTOS */
document.addEventListener("keydown",e=>{
  if(new URLSearchParams(location.search).get("view")!=="conferencia"||e.target.matches("input,textarea,select"))return;
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="z"){
    e.preventDefault();const id=historicoConferidos.pop();if(id)window.marcarConferida(id,false);return;
  }
  const linhas=[...document.querySelectorAll("#tbody-conferencia tr[data-id]")];
  if(!linhas.length)return;
  if(e.key==="ArrowDown"){e.preventDefault();selecionarLinhaConferencia(indiceConferencia+1);}
  else if(e.key==="ArrowUp"){e.preventDefault();selecionarLinhaConferencia(indiceConferencia-1);}
  else if(e.key==="Enter"){e.preventDefault();executarConferencia(linhas[indiceConferencia].dataset.id);}
});

document.addEventListener("click",e=>{if(!e.target.closest(".position-relative"))fecharAutocompleteVendedor();});

document.addEventListener("DOMContentLoaded", () => {
  const hoje = hojeISO();diaOperacionalAtual=hoje;
  if (elemento("filtro-data-admin")) elemento("filtro-data-admin").value = hoje;
  if (elemento("filtro-data-motoboy")) elemento("filtro-data-motoboy").value = hoje;
  if (elemento("filtro-data-conferencia")) elemento("filtro-data-conferencia").value = hoje;
  if (elemento("filtro-ocorrencias-inicio")) elemento("filtro-ocorrencias-inicio").value = inicioCicloSextaISO(hoje);
  if (elemento("filtro-ocorrencias-fim")) elemento("filtro-ocorrencias-fim").value = fimCicloSextaISO(hoje);
  if (elemento("dav-aberta-data")) elemento("dav-aberta-data").value = hoje;
  if (elemento("ocorrencia-motoboy")) elemento("ocorrencia-motoboy").innerHTML = `<option value="">Selecione o motoboy</option>${opcoesMotoboysHTML(false, "")}`;

  preencherFiltroSituacaoDav();
  inicializarTema();
  inicializarConfigZonas();
  carregarMotosLocalmente();
  atualizarVendedoresUI();
  renderizarListaMotoboysConfig();
  atualizarNomesMotoboysUI();
  inicializarNavegacao();

  inicializarAlertaAviso();
  GRSControle.iniciar();
  iniciarAlmoco();
  GRSViagens.iniciar();
  iniciarSLA();
  iniciarListenersFirebase();
  setTimeout(encerrarEntregasAntigas,1500);
  setInterval(encerrarEntregasAntigas,30000);
  renderizarListas();
});

/* FUNÇÕES DO HTML */
Object.assign(window,{
  renderizarListas,renderizarOcorrencias,renderizarDavsAbertas,exportarXLSX,exportarDavsAbertasXLSX,checarAvisosCliente,capitalizarInput,filtrarVendedores,
  selecionarVendedor,navegarSugestoesVendedor,adicionarVendedor,removerVendedor,
  identificarMotoboyAutomatico,executarConferencia,selecionarLinhaConferencia,
  editarMoto,salvarEdicaoMoto,abrirModalManutencao,salvarManutencao,exibirToastConfirmacao,
  salvarNomesMotoboys,buscarEnderecoNoMapa,importarKMLZonas,restaurarZonasPadrao,
  centralizarMapaEndereco,verTodasZonasMapa,salvarFundoMapa
});
// Histórico local. Cada módulo pode expor suas próprias alterações por data.
(function instalarHistoricoConfiguracoes(){
  const modal=document.getElementById('modalConfiguracoes');
  const tabs=modal?.querySelector('#config-tabs');
  const conteudo=modal?.querySelector('.tab-content');
  if(!tabs||!conteudo||document.getElementById('cfg-alteracoes'))return;
  const icone='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5M12 7v5l3 2"/></svg>';
  tabs.insertAdjacentHTML('beforeend','<li class="nav-item" role="presentation"><button class="nav-link" id="cfg-log-tab" data-bs-toggle="pill" data-bs-target="#cfg-alteracoes" type="button" role="tab" aria-controls="cfg-alteracoes" aria-selected="false">'+icone+'Histórico</button></li>');
  conteudo.insertAdjacentHTML('beforeend','<div class="tab-pane fade" id="cfg-alteracoes" role="tabpanel" aria-labelledby="cfg-log-tab" tabindex="0"><section class="config-section"><div class="config-section-heading"><span class="config-section-icon">'+icone+'</span><div><h6>Histórico de alterações</h6><p>Recursos carregados nesta aba do navegador.</p></div></div><div class="config-section-content" style="font-size:.88rem"></div></section></div>');
  const lista=conteudo.querySelector('#cfg-alteracoes .config-section-content');
  const registros=[
    ['2026-12-22','Histórico de alterações disponível nas Configurações.'],
    ['2026-12-17','Crie uma ocorrência nos detalhes da entrega com os dados já preenchidos.']
  ];
  const h=window.GRSHistorico;
  if(Array.isArray(h?.alteracoes))registros.push(...h.alteracoes);
  if(window.GRSFolgas?.zonas&&document.getElementById('grs-folga-config-select')){
    registros.push(['2026-12-17','Escolha o motoboy de folga e use o mapa KML correspondente.']);
  }
  // Reconhecer também a correção distribuída antes da criação deste painel.
  if(!h?.alteracoes?.length&&h?.podeEncerrarAutomaticamente?.({status:'Pendente',data_lancamento:'2026-12-21'},Date.parse('2026-12-22T12:00:00-03:00'))===false){
    registros.push(['2026-12-22','A virada do dia mantém as entregas pendentes em aberto.']);
  }else if(!h?.alteracoes?.length){
    const aviso=document.createElement('div');
    aviso.className='alert alert-warning py-2';
    aviso.textContent='Não foi possível confirmar a mudança nas pendentes. Confira se historico.js foi substituído e recarregue a página com Ctrl + F5.';
    lista.append(aviso);
  }
  let anterior,grupo;
  for(const [dia,texto] of registros.sort(([a],[b])=>b.localeCompare(a))){
    if(dia!==anterior){
      const data=document.createElement('time');
      data.dateTime=dia;
      data.textContent=dia.split('-').reverse().join('/');
      data.className='d-block fw-bold mb-2';
      data.style.color='var(--cfg-accent)';
      grupo=document.createElement('ul');
      grupo.className='ps-3 mb-0';
      if(anterior)data.classList.add('border-top','pt-3','mt-3');
      lista.append(data,grupo);
      anterior=dia;
    }
    const item=document.createElement('li');
    item.textContent=texto;
    item.className='mb-1';
    grupo.append(item);
  }
})();
