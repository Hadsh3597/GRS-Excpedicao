(function (root) {
    'use strict';
    const MAX = 2048, DEFAULT = 'Mogi Guaçu, SP, Brasil';
    const normalize = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const localCities = /(?:^|[,;–-]\s*)(mogi guacu|mogi mirim|mogimirim|mogiguacu|estiva gerbi|itapira|conchal|espirito santo do pinhal|aguai|santo antonio de posse|campinas|artur nogueira|holambra|jaguariuna|sao joao da boa vista|sao paulo)(?=\s*(?:$|[,;–-]|\d{5}-?\d{3}\b))/;
    function address(row) {
        let a = String(row?.endereco ?? '').replace(/[\r\n\t|]+/g, ', ').replace(/\s+/g, ' ').replace(/\s*,\s*/g, ', ').replace(/(?:,\s*){2,}/g, ', ').trim().replace(/^[,;\s]+|[,;\s]+$/g, ''); if (!a || /^(?:[-–—.\s]+|n\/?a|nao informado|sem endereco|undefined|null)$/i.test(normalize(a))) return '';
        const city = String(row?.cidade ?? row?.municipio ?? '').trim(), uf = String(row?.uf ?? row?.estado ?? '').trim(); const n = normalize(a);
        // Preserve explicit municipality/state or a complete CEP; add locality only if missing.
        if (city) { if (!n.split(/[,;–-]/).some(part => part.trim() === normalize(city))) a += ', ' + city; if (uf && !new RegExp('(?:^|[,\\s-])' + normalize(uf).replace(/[^a-z]/g, '') + '(?:$|[,\\s-])', 'i').test(normalize(a))) a += ', ' + uf; return a; }
        if (localCities.test(n) || /\b\d{5}-?\d{3}\b/.test(n) || /[,;–-]\s*[^,;]*[a-z][^,;]*[,–-]\s*(?:ac|al|ap|am|ba|ce|df|es|go|ma|mt|ms|mg|pa|pb|pr|pe|pi|rj|rn|rs|ro|rr|sc|sp|se|to)\b/i.test(n) || /\b(?:brasil|brazil)\s*$/i.test(n)) return a;
        if (/(?:,|\s-\s)\s*(?:ac|al|ap|am|ba|ce|df|es|go|ma|mt|ms|mg|pa|pb|pr|pe|pi|rj|rn|rs|ro|rr|sc|sp|se|to)$/i.test(n)) { if (/(?:,|\s-\s)\s*sp$/i.test(n) && !/[a-z]{2,}\s*[-,]\s*sp$/i.test(n)) return a.replace(/(?:,|\s-\s)\s*sp$/i, '') + ', ' + DEFAULT; return a; }
        return a + ', ' + DEFAULT;
    }
    function individual(row) { const a = address(row); if (!a) return null; const u = new URL('https://www.google.com/maps/search/'); u.searchParams.set('api', '1'); u.searchParams.set('query', a); return u.href.length <= MAX ? u.href : null; }
    function directions(rows) { const a = rows.map(address); if (!a.length || a.some(x => !x)) return null; const u = new URL('https://www.google.com/maps/dir/'); u.searchParams.set('api', '1'); u.searchParams.set('destination', a.at(-1)); u.searchParams.set('travelmode', 'driving'); if (a.length > 1) u.searchParams.set('waypoints', a.slice(0, -1).join('|')); return u.href.length <= MAX ? u.href : null; }
    // Experimental: one URL, in the exact card order, without a waypoint-count cap.
    function complete(rows) {
        const bad = rows.filter(r => !individual(r));
        if (bad.length) return { bad, url: null, reason: 'address' };
        if (!rows.length) return { bad: [], url: null, reason: 'empty' };
        const url = directions(rows);
        return { bad: [], url, reason: url ? null : 'length' };
    }
    const token = e => JSON.stringify([String(e.key), e.attempt ?? 1, String(e.trip || '')]);
    function reconcile(rows, order) { const by = new Map(rows.map(r => [token(r), r])), result = []; for (const t of Array.isArray(order) ? order : []) { if (by.has(t)) { result.push(by.get(t)); by.delete(t); } } return [...result, ...by.values()]; }
    root.GRSRotas = { address, individual, directions, complete, token, reconcile }; if (typeof module !== 'undefined') module.exports = root.GRSRotas;
})(typeof window === 'undefined' ? globalThis : window);
