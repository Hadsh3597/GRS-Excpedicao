const $=id=>document.getElementById(id);
const status=msg=>{$('status').textContent=msg;};
const names={index:'Controle de expedição',home:'Início',dashboard:'Dashboard operacional',dash:'GRS Analytics',motoboy:'Portal do motoboy'};
const fmt=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
const timefmt=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'});
const dayfmt=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit'});
let data=null,epoch=0,controller=null,connected=false,signedIn=false,busy=false;
const number=v=>v==null?'—':Number(v).toLocaleString('pt-BR',{maximumFractionDigits:1});
const date=v=>v==null?'—':fmt.format(v*1000);
function duration(v){if(v==null)return '—';if(v<60)return v+' s';const m=Math.round(v/60);return m<60?m+' min':Math.floor(m/60)+' h '+m%60+' min';}
function render(){
    if(!data)return;
    const {current,pages,metrics:m}=data;
    for(const [id,key] of [['live','online'],['active','active'],['idle','idle']])$(id).textContent=connected?number(current[key]):'—';
    $('live-dot').classList.toggle('active',connected);
    $('live-updated').textContent=connected?'Atualizado às '+timefmt.format(data.now*1000)+' · abas agrupadas por navegador':'API indisponível · último histórico salvo na tela';
    $('max').textContent=number(m?.peak);$('peak-time').textContent=date(m?.peak_ts);
    $('active-max').textContent=number(m?.active_peak);$('active-peak-time').textContent=date(m?.active_peak_ts);
    $('min').textContent=number(m?.min);$('avg').textContent=number(m?.average);$('unique').textContent=number(m?.unique);$('duration').textContent=duration(m?.duration);
    $('chart-hint').textContent=Number($('days').value)===1?'Média das amostras por intervalo de 15 minutos':'Média das amostras por dia no horário escolhido';
    $('coverage').textContent=data.first==null?'Ainda não existem amostras.':'Início do histórico: '+date(data.first)+' · '+(m?.sample_count||0)+' amostras no período · lacunas sem dados não entram no cálculo.';
    $('pages').replaceChildren();
    for(const [key,name] of Object.entries(names)){
        const row=document.createElement('div');row.className='access-page-row';
        const label=document.createElement('span'),n=document.createElement('strong');
        label.textContent=name;n.textContent=connected?number(pages[key]):'—';row.append(label,n);$('pages').append(row);
    }
    chart(data.points);
}
function chart(bins){
    const canvas=$('graph'),w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
    const dpr=window.devicePixelRatio||1;canvas.width=w*dpr;canvas.height=h*dpr;
    const c=canvas.getContext('2d');c.scale(dpr,dpr);
    const css=getComputedStyle(document.documentElement),color=k=>css.getPropertyValue(k).trim();
    c.font='11px Arial';c.fillStyle=color('--grs-muted');
    if(!bins.length||bins.every(b=>b.online==null)){c.fillText('Sem dados para este período.',12,28);return;}
    const left=36,top=15,bottom=h-34,space=(w-left-16)/Math.max(1,bins.length-1),max=Math.max(1,...bins.map(b=>b.online||0)),step=Math.max(1,Math.ceil(max/4)),scale=Math.ceil(max/step)*step;
    for(let v=0;v<=scale;v+=step){const y=bottom-v/scale*(bottom-top);c.strokeStyle=color('--grs-line');c.beginPath();c.moveTo(left,y);c.lineTo(w-8,y);c.stroke();c.fillStyle=color('--grs-muted');c.fillText(String(v),5,y+4);}
    for(const [key,tone] of [['online','--grs-blue'],['active','--grs-green'],['idle','--grs-amber']]){
        c.strokeStyle=color(tone);c.fillStyle=color(tone);c.lineWidth=2;let prev=null;
        bins.forEach((b,i)=>{
            if(b[key]==null){prev=null;return;}
            const x=left+i*space,y=bottom-b[key]/scale*(bottom-top);
            if(prev){c.beginPath();c.moveTo(...prev);c.lineTo(x,y);c.stroke();}
            c.beginPath();c.arc(x,y,2,0,Math.PI*2);c.fill();prev=[x,y];
        });
    }
    const labelFmt=Number($('days').value)===1?timefmt:dayfmt;
    c.fillStyle=color('--grs-muted');bins.forEach((b,i)=>{if(i%Math.max(1,Math.ceil(bins.length/(w/65)))===0){const label=labelFmt.format(b.ts*1000);c.fillText(label,Math.min(left+i*space,w-38),bottom+17);}});
    canvas.setAttribute('aria-label','Conexões por intervalo: '+bins.map(b=>labelFmt.format(b.ts*1000)+(b.online==null?' sem dados':' online '+number(b.online)+', ativos '+number(b.active)+', ociosos '+number(b.idle))).join('; '));
}
function showLogin(message='Entre para consultar o monitoramento.'){
    epoch++;controller?.abort();signedIn=false;data=null;connected=false;$('panel').hidden=true;$('logout').hidden=true;$('login').hidden=false;$('password').value='';status(message);
}
async function refresh(initial=false){
    if(!signedIn&&!initial)return;
    if($('from').value >= $('to').value){status('O horário final deve ser posterior ao inicial.');return;}
    const e=++epoch;controller?.abort();controller=new AbortController();
    const requestController=controller;
    const timeout=setTimeout(()=>requestController.abort(),10000);
    const params=new URLSearchParams({days:$('days').value,start:$('from').value,end:$('to').value});
    try{
        const result=await fetch('/api/acessos/stats?'+params,{credentials:'same-origin',cache:'no-store',signal:requestController.signal});
        if(e!==epoch)return;
        if(result.status===401){showLogin(initial?'Entre para consultar o monitoramento.':'Sua sessão terminou. Entre novamente.');return;}
        if(!result.ok)throw new Error('HTTP '+result.status);
        const value=await result.json();if(e!==epoch)return;
        data=value;signedIn=true;connected=true;$('login').hidden=true;$('logout').hidden=false;$('panel').hidden=false;status('');render();
    }catch(err){
        if(e!==epoch)return;
        connected=false;status('Não foi possível consultar a API. Verifique a conexão e a configuração.');render();
    }finally{clearTimeout(timeout);}
}
$('login-form').onsubmit=async ev=>{
    ev.preventDefault();if(busy)return;busy=true;
    const b=ev.submitter;b.disabled=true;
    const key=$('password').value.trim();$('password').value='';status('Entrando...');
    epoch++;controller?.abort();
    try {
        const response=await fetch('/api/acessos/login',{
            method:'POST',credentials:'same-origin',cache:'no-store',
            headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
            body:JSON.stringify({remember:$('remember').checked}),signal:AbortSignal.timeout(10000)
        });
        if(!response.ok){status(response.status===401?'Chave administrativa inválida.':response.status===429?'Muitas tentativas. Aguarde um minuto.':'Não foi possível entrar.');return;}
        await refresh(true);
    }catch{status('Não foi possível entrar. Confira a conexão e use HTTPS.');}
    finally{busy=false;b.disabled=false;}
};
$('logout').onclick=async()=>{
    if(busy)return;busy=true;epoch++;controller?.abort();
    const b=$('logout');b.disabled=true;
    try{
        const r=await fetch('/api/acessos/logout',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(10000)});
        if(!r.ok)throw new Error();
        showLogin('Sessão encerrada.');
    }catch{status('Não foi possível encerrar a sessão no servidor. Tente novamente.');}
    finally{busy=false;b.disabled=false;}
};
$('theme').onclick=()=>{const dark=document.documentElement.dataset.theme!=='dark';document.documentElement.dataset.theme=dark?'dark':'light';try{localStorage.setItem('grs_tema',dark?'dark':'light');}catch{}render();};
for(const id of ['days','from','to'])$(id).addEventListener('change',()=>{if(!busy)void refresh();});
window.addEventListener('resize',render);
setInterval(()=>{if(signedIn&&!busy&&!$('panel').hidden)void refresh();},15000);
void refresh(true);
