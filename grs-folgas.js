/* Escala diária: perfis locais independentes do KML normal. */
(function(root){
  'use strict';
  const PREFIX='grs_folga_kml_v1_', SELECAO='grs_folga_dia_v1';
  const ids=['1','2','3','4'], cache=new Map(), $=id=>document.getElementById(id);
  let escolha=null, iniciada=false, diaVisto='', idVisto='', importando=false, storageErro=false;
  const hoje=()=>hojeISO();
  const idAtivo=()=>escolha?.dia===hoje()&&ids.includes(escolha.id)?escolha.id:'';
  const chave=id=>PREFIX+id;
  function lerEscolha(){
    try{const x=JSON.parse(localStorage.getItem(SELECAO)||'null');return x&&ids.includes(x.id)&&typeof x.dia==='string'?x:null;}
    catch{return null;}
  }
  function validarPerfil(id,zonas){
    if(!ids.includes(id)||!zonas)return false;
    const chaves=Object.keys(zonas);
    return chaves.length===3&&Object.entries(MAPA_MOTOBOYS_IDS).every(([z,m])=>m===id?!zonas[z]:!!zonas[z]);
  }
  function perfil(id){
    if(!ids.includes(id))return null;
    if(cache.has(id))return cache.get(id);
    let resultado=null;
    try{
      const p=JSON.parse(localStorage.getItem(chave(id))||'null');
      const zonas=validarZonas(p?.zonas);
      if(validarPerfil(id,zonas))resultado={nomeArquivo:String(p.nomeArquivo||'KML'),zonas};
    }catch{}
    cache.set(id,resultado);return resultado;
  }
  // null = escala normal; objeto vazio = perfil selecionado indisponível (não atribuir).
  function zonas(){const id=idAtivo();return id?(perfil(id)?.zonas||{}):null;}
  function podeCadastrar(id){return ids.includes(String(id))&&String(id)!==idAtivo();}
  function aplicarCadastro(reset=false){
    const select=$('motoboy');if(!select)return;
    const id=idAtivo();
    const placeholder=select.querySelector('option[data-folga-placeholder]');
    if(id&&!placeholder){
      const op=new Option('Selecione o entregador','');op.dataset.folgaPlaceholder='1';op.disabled=true;
      select.prepend(op);
    }else if(!id&&placeholder){placeholder.remove();}
    for(const op of select.options){if(ids.includes(op.value))op.disabled=op.value===id;}
    if(id&&(reset||select.value===id||!ids.includes(select.value)))select.value='';
    else if(!id&&(reset||!select.value))select.value='1';
  }
  function avisar(msg){
    const el=$('grs-folga-aviso');if(!el)return;
    el.textContent=msg||'';el.hidden=!msg;
  }
  function estado(){
    const id=idAtivo();
    if(!id)return 'Distribuição normal.';
    const p=perfil(id);
    return p?'Folga de '+nomeMotoboy(id)+' · '+p.nomeArquivo:'Mapa de folga indisponível. Importe o KML ou selecione Ninguém.';
  }
  function renderSeletores(){
    const id=idAtivo();
    for(const [el,normal] of [[$('grs-folga-hoje'),'Ninguém'],[$('grs-folga-config-select'),'Ninguém — escala normal']]){
      if(!el)continue;
      const items=[new Option(normal,''),...ids.map(i=>new Option(nomeMotoboy(i),i))];
      el.replaceChildren(...items);el.value=id;
    }
    const status=$('grs-folga-situacao');if(status)status.textContent=estado();
    avisar((storageErro?'Não foi possível salvar a escala neste navegador. ': '')+(id?(perfil(id)?'Folga: '+nomeMotoboy(id):'Mapa de folga indisponível. Confira em Configurações → Zonas.'):''));
  }
  function alterarCadastro(){
    const select=$('motoboy'),temEndereco=!!$('endereco')?.value.trim();
    aplicarCadastro(true);
    // Nunca conservar uma sugestão feita com o mapa anterior no formulário em edição.
    if(temEndereco&&select){
      select.value='';
      const status=$('status-geocoding');
      if(status){status.textContent='Escala alterada. Confira o entregador ou consulte novamente o endereço.';status.className='form-text text-warning';}
    }
  }
  function renderPerfis(){
    const el=$('grs-folga-perfis');if(!el)return;
    const frag=document.createDocumentFragment();
    for(const id of ids){
      const p=perfil(id),row=document.createElement('div');row.className='grs-folgas-perfil';
      const dot=document.createElement('span');dot.className='grs-folgas-cor';
      dot.style.background=nomesMotoboys[id]?.cor||'#888';
      const info=document.createElement('div');info.className='grs-folgas-perfil-info';
      const title=document.createElement('strong');title.className='small';title.textContent='Folga de '+nomeMotoboy(id);
      const descr=document.createElement('small');descr.className='text-muted';descr.textContent=p?p.nomeArquivo:'KML não importado';
      info.append(title,descr);
      const file=document.createElement('input');file.type='file';file.accept='.kml';file.hidden=true;file.id='grs-folga-arquivo-'+id;
      const btn=document.createElement('button');btn.type='button';btn.className='btn btn-sm btn-outline-secondary';btn.textContent=p?'Substituir':'Importar';btn.disabled=importando;
      btn.setAttribute('aria-label',(p?'Substituir':'Importar')+' mapa da folga de '+nomeMotoboy(id));
      btn.onclick=()=>file.click();
      file.onchange=()=>{const f=file.files?.[0];if(f)importar(id,f);file.value='';};
      row.append(dot,info,btn,file);frag.append(row);
    }
    el.replaceChildren(frag);
  }
  function mensagem(msg,erro=false){
    const el=$('grs-folga-import-status');if(!el)return;
    el.className='small mt-2 '+(erro?'text-danger':'text-success');el.textContent=msg;
  }
  async function importar(id,file){
    if(importando)return false;
    importando=true;renderPerfis();mensagem('Lendo mapa…');
    try{
      if(!ids.includes(id)||!file||!/\.kml$/i.test(file.name))throw Error('Selecione um arquivo .KML (não KMZ).');
      if(file.size>KML_TAMANHO_MAX)throw Error('Arquivo muito grande (máximo 5 MB).');
      const r=lerKML(await file.text()),zs=validarZonas(r.zonas);
      if(r.ignorados.length)throw Error('Polígono com nome não reconhecido: '+r.ignorados.join(', ')+'.');
      if(!validarPerfil(id,zs))throw Error('O mapa precisa conter somente as zonas dos outros três motoboys, sem a de '+nomeMotoboy(id)+'.');
      const p={nomeArquivo:file.name,zonas:zs};
      localStorage.setItem(chave(id),JSON.stringify(p));cache.set(id,p);
      if(id===idAtivo())alterarCadastro();
      mensagem('Mapa de folga de '+nomeMotoboy(id)+' salvo.');
      renderSeletores();return true;
    }catch(e){mensagem('Não foi possível importar: '+(e.message||'erro ao salvar')+' O mapa anterior foi mantido.',true);return false;}
    finally{importando=false;renderPerfis();}
  }
  function selecionar(id){
    id=String(id||'');
    if(id&&(!ids.includes(id)||!perfil(id))){
      renderSeletores();avisar('Importe primeiro o KML da folga em Configurações → Zonas.');
      mensagem('Importe primeiro o KML da folga selecionada.',true);return false;
    }
    const anterior=idAtivo();
    try{
      if(id)localStorage.setItem(SELECAO,JSON.stringify({dia:hoje(),id}));
      else localStorage.removeItem(SELECAO);
      escolha=id?{dia:hoje(),id}:null;storageErro=false;
    }catch{storageErro=true;renderSeletores();mensagem('Não foi possível salvar a seleção. A escala anterior foi mantida.',true);return false;}
    diaVisto=hoje();idVisto=idAtivo();
    if(anterior!==idVisto)alterarCadastro();
    renderSeletores();mensagem('');return true;
  }
  function conferirDia(){
    const dia=hoje(),id=idAtivo();
    if(dia===diaVisto&&id===idVisto)return;
    const mudou=id!==idVisto;diaVisto=dia;idVisto=id;
    if(mudou)alterarCadastro();
    renderSeletores();
  }
  function atualizarNomes(){
    if(!iniciada)return;
    renderSeletores();aplicarCadastro();
    if($('modalConfiguracoes')?.classList.contains('show'))renderPerfis();
  }
  function iniciar(){
    if(iniciada)return;iniciada=true;escolha=lerEscolha();diaVisto=hoje();idVisto=idAtivo();
    for(const id of ['grs-folga-hoje','grs-folga-config-select']){
      const select=$(id);if(select)select.addEventListener('change',()=>selecionar(select.value));
    }
    $('modalConfiguracoes')?.addEventListener('show.bs.modal',()=>{renderSeletores();renderPerfis();});
    root.addEventListener('storage',e=>{
      if(e.key===null||e.key===SELECAO||e.key?.startsWith(PREFIX)){
        const anterior=idAtivo();
        if(e.key===null)cache.clear();
        else if(e.key.startsWith(PREFIX))cache.delete(e.key.slice(PREFIX.length));
        escolha=lerEscolha();diaVisto=hoje();idVisto=idAtivo();
        if(anterior!==idVisto||idVisto&&(e.key===null||e.key===chave(idVisto)))alterarCadastro();
        renderSeletores();if($('modalConfiguracoes')?.classList.contains('show'))renderPerfis();
      }
    });
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)conferirDia();});
    setInterval(conferirDia,30000);
    renderSeletores();aplicarCadastro();
  }
  root.GRSFolgas={iniciar,atualizarNomes,zonas,podeCadastrar,aplicarCadastro};
})(window);
