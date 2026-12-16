(function(root){
  'use strict';
  const LIMIT=40;
  const normalNome=v=>String(v??'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
  const normalDav=v=>String(v??'').trim().replace(/^#\s*/,'').toLowerCase();
  const davUtil=v=>!!v&&!/^0+$/.test(v)&&v!=='-';
  // Optimal string alignment: adjacent transposition counts as one edit.
  function distancia(a,b){
    const d=Array.from({length:a.length+1},()=>new Uint16Array(b.length+1));
    for(let i=0;i<=a.length;i++)d[i][0]=i;
    for(let j=0;j<=b.length;j++)d[0][j]=j;
    for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++){
      d[i][j]=Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(a[i-1]===b[j-1]?0:1));
      if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])d[i][j]=Math.min(d[i][j],d[i-2][j-2]+1);
    }
    return d[a.length][b.length];
  }
  function nomeParecido(a,b){
    if(!a||!b||a===b||a.length>160||b.length>160)return false;
    const x=a.split(' '),y=b.split(' ');
    if(x.length!==y.length||Math.abs(a.length-b.length)>2)return false;
    let total=0;
    for(let i=0;i<x.length;i++){
      if(x[i]===y[i])continue;
      const max=Math.max(x[i].length,y[i].length);
      if(max<4||Math.abs(x[i].length-y[i].length)>1)return false;
      const d=distancia(x[i],y[i]);
      if(d>1)return false;
      total+=d;
      if(total>(Math.max(a.length,b.length)>=14?2:1))return false;
    }
    return total>0;
  }
  const labels=['DAV e nome iguais','Mesma DAV · nome parecido','Mesma DAV · nome diferente','Mesmo nome · DAV diferente','Nome parecido · DAV diferente'];
  function buscar(dav,entregas,data=e=>String(e.data||'')){
    const numero=normalDav(dav.comanda),nome=normalNome(dav.cliente),matches=[];
    for(const e of entregas||[]){
      if(!e)continue;
      const n=normalNome(e.cliente),v=normalDav(e.dav);
      const igualDav=davUtil(numero)&&numero===v,igualNome=!!nome&&nome===n;
      const parecido=!igualNome&&nomeParecido(nome,n);
      let tipo=-1;
      if(igualDav&&igualNome)tipo=0;
      else if(igualDav&&parecido)tipo=1;
      else if(igualDav)tipo=2;
      else if(igualNome)tipo=3;
      else if(parecido)tipo=4;
      if(tipo>=0)matches.push({entrega:e,tipo,data:String(data(e)||'')});
    }
    matches.sort((a,b)=>a.tipo-b.tipo||b.data.localeCompare(a.data)||(Number(b.entrega.id)||0)-(Number(a.entrega.id)||0));
    return matches;
  }
  const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  let modal=null,body=null,sub=null,trigger=null;
  function criarModal(){
    modal=el('div','modal fade');modal.id='grs-dav-consulta';modal.tabIndex=-1;modal.setAttribute('aria-labelledby','grs-dav-consulta-titulo');modal.setAttribute('aria-hidden','true');
    const dialog=el('div','modal-dialog modal-dialog-centered modal-dialog-scrollable modal-lg');
    const content=el('div','modal-content');const header=el('div','modal-header');
    const titles=el('div','grs-dav-consulta-titles');const title=el('h5','modal-title','Entregas relacionadas');title.id='grs-dav-consulta-titulo';sub=el('div','grs-dav-consulta-muted');titles.append(title,sub);
    const x=el('button','btn-close');x.type='button';x.setAttribute('data-bs-dismiss','modal');x.setAttribute('aria-label','Fechar');header.append(titles,x);
    body=el('div','modal-body');const footer=el('div','modal-footer');const close=el('button','btn btn-outline-secondary btn-sm','Fechar');close.type='button';close.setAttribute('data-bs-dismiss','modal');footer.append(close);content.append(header,body,footer);dialog.append(content);modal.append(dialog);document.body.append(modal);
    modal.addEventListener('hidden.bs.modal',()=>{if(trigger?.isConnected)trigger.focus({preventScroll:true});trigger=null;});
  }
  function abrir(dav,context,button){
    if(!root.bootstrap?.Modal)return;
    if(!modal)criarModal();trigger=button;
    sub.textContent=`Comanda #${dav.comanda??'–'} · ${dav.cliente??'–'}`;
    body.replaceChildren();
    const resumo=el('section','grs-dav-consulta-resumo');
    const resumoTitulo=el('div','grs-dav-consulta-resumo-title','Entrega anotada');
    const resumoTopo=el('div','grs-dav-consulta-row');
    resumoTopo.append(el('strong','',`Comanda #${dav.comanda??'–'} · ${dav.cliente??'–'}`));
    resumoTopo.append(el('span','grs-dav-consulta-status',String(dav.situacaoLabel||dav.situacao||'Situação não informada')));
    resumo.append(resumoTitulo,resumoTopo);
    const metaPartes=[];
    if(dav.data)metaPartes.push(context.formatData ? context.formatData(dav.data) : String(dav.data));
    if(dav.vendedor)metaPartes.push(String(dav.vendedor));
    metaPartes.push(dav.valor==null||dav.valor===''?'Valor não informado':context.moeda(dav.valor));
    resumo.append(el('div','grs-dav-consulta-muted',metaPartes.join(' · ')));
    body.append(resumo);
    if(!context.pronto){body.append(el('p','grs-dav-consulta-muted','O histórico de entregas ainda não está disponível. Aguarde a sincronização e abra novamente.'));}
    else{
      const results=buscar(dav,context.entregas,context.data);
      if(!results.length)body.append(el('p','grs-dav-consulta-empty','Nenhuma entrega correspondente foi encontrada no histórico carregado.'));
      else{
        body.append(el('p','grs-dav-consulta-muted',`${results.length} ${results.length===1?'resultado encontrado':'resultados encontrados'}${results.length>LIMIT?' · exibindo os '+LIMIT+' mais relevantes':''}. Confira os dados antes de considerar uma correspondência.`));
        let previous=-1;
        for(const r of results.slice(0,LIMIT)){
          if(r.tipo!==previous){body.append(el('h6','grs-dav-consulta-group'+(r.tipo===0?' is-exact':''),labels[r.tipo]));previous=r.tipo;}
          const e=r.entrega,card=el('article','grs-dav-consulta-item');
          const top=el('div','grs-dav-consulta-row');top.append(el('strong','',`DAV #${e.dav??'–'} · ${e.cliente??'–'}`),el('span','grs-dav-consulta-status',String(e.status||'Status não informado')));card.append(top);
          const meta=el('div','grs-dav-consulta-muted');meta.textContent=[context.formatData(r.data),e.motoboy?context.motoboy(e.motoboy):'Sem entregador',e.valor==null||e.valor===''?'Valor não informado':context.moeda(e.valor),String(e.pagamento??'').trim()||'Pagamento não informado'].join(' · ');card.append(meta);
          if(e.endereco)card.append(el('div','grs-dav-consulta-address',String(e.endereco)));
          if(e.status==='Não Entregue'&&e.motivo_nao_entrega)card.append(el('div','grs-dav-consulta-muted',`Motivo: ${e.motivo_nao_entrega}`));
          body.append(card);
        }
      }
      if(context.conectado===false)body.append(el('p','grs-dav-consulta-muted','Sem conexão: resultados do último histórico recebido.'));
    }
    root.bootstrap.Modal.getOrCreateInstance(modal).show();
  }
  function ativar(card,dav,contexto){
    const article=card.querySelector('.dav-aberta-card');if(!article||dav.situacao!=='entrega')return;
    article.classList.add('grs-dav-consultavel');
    const b=el('button','grs-dav-consulta-link','Consultar entregas');b.type='button';b.setAttribute('aria-haspopup','dialog');
    const vendor=article.querySelector('.dav-aberta-vendedor');vendor.append(b);
    const open=()=>abrir(dav,contexto(),b);
    b.addEventListener('click',open);
    article.addEventListener('click',event=>{if(event.target.closest('button,select,option,input,label,a,textarea'))return;if(String(root.getSelection?.()||'').trim())return;open();});
  }
  root.GRSDavConsulta={buscar,ativar,nomeParecido,normalNome};
})(typeof window!=='undefined'?window:globalThis);
