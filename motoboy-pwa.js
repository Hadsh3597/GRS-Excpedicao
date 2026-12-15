'use strict';
if ('serviceWorker' in navigator && window.isSecureContext) { window.addEventListener('load', async () => { try { await navigator.serviceWorker.register('./motoboy-sw.js', { scope: './motoboy.html', updateViaCache: 'none' }); } catch (err) { console.warn('GRS: instalação do aplicativo indisponível.', err); } }); }
