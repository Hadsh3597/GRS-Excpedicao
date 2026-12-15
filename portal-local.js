(function () {
  'use strict';
  const config = {
    apiKey: "AIzaSyCVNEMoCrzed5Pn6leILGJd-hgNAbWyo2E",
    authDomain: "sistema-de-entregas-89bab.firebaseapp.com",
    databaseURL: "https://sistema-de-entregas-89bab-default-rtdb.firebaseio.com",
    projectId: "sistema-de-entregas-89bab",
    storageBucket: "sistema-de-entregas-89bab.firebasestorage.app",
    messagingSenderId: "383878275976",
    appId: "1:383878275976:web:4f2d952e2af82ff0c1503d",
    measurementId: "G-30BH511H4Y"
  };
  if (!firebase.apps.length) firebase.initializeApp(config);
  const db = firebase.database();
  const ids = ['1', '2', '3', '4'], defaults = { 1: 'Wellington', 2: 'Rogerio', 3: 'Giovane', 4: 'Djavan' };
  const norm = s => String(s ?? '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ');
  const name = (data, id) => String(data?.[id]?.nome || defaults[id]);
  async function digest(code) { if (!crypto.subtle) throw Error('Abra o portal por HTTPS.'); return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code))), b => b.toString(16).padStart(2, '0')).join(''); }
  window.GRSPortalLocal = { db, ids, name, norm, digest, codes: db.ref('configuracoes/portal_motoboys'), names: db.ref('configuracoes/motoboys') };
})();
