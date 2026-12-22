// Monitoramento independente. Não lê nem escreve dados do Firebase.
(() => {
    const page = document.querySelector('script[data-grs-presence]')?.dataset.grsPresence;
    if (!page) return;
    const endpoint = '/api/acessos/heartbeat';
    const token = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('');
    let browser;
    try {
        browser = localStorage.getItem('grs_access_browser_v2');
        if (!/^[0-9a-f]{32}$/.test(browser || '')) {
            browser = token();
            localStorage.setItem('grs_access_browser_v2', browser);
        }
    } catch { browser = token(); }
    let tab = token(), lastActivity = Date.now(), suspended = false, tracking = false;
    const route = page === 'motoboy' ? document.getElementById('route-view') : null;
    const wanted = () => !suspended && (!route || !route.hidden);
    const activity = () => { if (wanted()) lastActivity = Date.now(); };
    for (const event of ['pointerdown','keydown','scroll','touchstart']) {
        window.addEventListener(event, activity, {passive:true,capture:true});
    }
    const data = event => JSON.stringify({browser,tab,page,event,idle:Math.max(0,Math.min(86400000,Date.now()-lastActivity))});
    function beat() {
        if (!wanted()) return;
        tracking = true;
        // Falhar aqui nunca deve bloquear o sistema de entregas.
        fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:data('beat'),cache:'no-store',keepalive:true})
            .catch(()=>{});
    }
    function leave() {
        if (!tracking) return;
        tracking=false;
        const body=data('leave');
        try {
            if(navigator.sendBeacon?.(endpoint,new Blob([body],{type:'application/json'})))return;
            fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body,keepalive:true}).catch(()=>{});
        } catch {}
    }
    if(route) new MutationObserver(()=>{
        if(wanted()&&!tracking){tab=token();lastActivity=Date.now();beat();}
        else if(!wanted())leave();
    }).observe(route,{attributes:true,attributeFilter:['hidden']});
    window.addEventListener('pagehide',()=>{suspended=true;leave();});
    window.addEventListener('pageshow',event=>{
        if(event.persisted){suspended=false;tab=token();beat();}
    });
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')beat();});
    window.addEventListener('online',beat);
    setInterval(beat,15000);
    beat();
})();
