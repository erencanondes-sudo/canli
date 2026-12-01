/*
 * EKSİK OYUNCULAR: bugün ve sonraki günlerin başlamamış maçları, kadro veren ligler. API-Football /injuries?ids= (20 maç bir istekte):
 * bugünün maçları EKSIK_BUGUN'de, diğerleri EKSIK_DIGER'de bir; turda en fazla EKSIK_TUR_ISTEK istek, API hakkı azaldıysa hiç.
 * Maç başına takım başına [ad, "e" (oynamayacak) | "s" (şüpheli), neden (API'nin, İngilizce)]; günün maç bilgisi dosyasına
 * (bilgi/{gün}.json, 5. alan) yazılır. Muhtemel 11'i telefon hesaplar (sunucu/VERITABANI.md → "Muhtemel 11").
 */

const A = require('./ayarlar');
const api = require('./api');
const B = require('./bicim');

const eksikler = new Map();      /* maç no → { takım no: [[ad, tür, neden], ...] } */
const zaman = new Map();         /* maç no → son çekiliş (ms) */

/* Maçların eksik oyuncuları (en fazla 20 maç) */
async function cek(nolar) {
    const liste = await api.istek('/injuries?ids=' + nolar.join('-'));
    const bulunan = new Map(nolar.map(no => [no, {}]));
    for (const r of liste) {
        if (!r.fixture || !r.team || !r.player || !r.player.name || !bulunan.has(r.fixture.id)) continue;
        const mac = bulunan.get(r.fixture.id);
        (mac[r.team.id] = mac[r.team.id] || []).push([B.ad(r.player.name), r.player.type === 'Missing Fixture' ? 'e' : 's', r.player.reason || '']);
    }
    bulunan.forEach((mac, no) => {
        eksikler.set(no, mac);
        zaman.set(no, Date.now());
    });
}

/* Her turda (index.js): maclar (sunucunun maçları), bugun (bugünün adı), secili(k): eksikleri çekilecek maç mı */
async function adim({ maclar, bugun, secili }) {
    if (!api.yedekte()) {
        const gelen = [...maclar.values()].filter(secili).sort((a, b) => a.f.fixture.timestamp - b.f.fixture.timestamp)
            .filter(k => Date.now() - (zaman.get(k.f.fixture.id) || 0) >= (k.gun === bugun ? A.EKSIK_BUGUN : A.EKSIK_DIGER))
            .map(k => k.f.fixture.id);
        for (let i = 0; i < gelen.length && i < A.EKSIK_TUR_ISTEK * 20; i += 20) {
            try {
                await cek(gelen.slice(i, i + 20));
            } catch (e) {
                console.error('Eksik oyuncular çekilemedi: ' + e.message);
                break;
            }
        }
    }

    /* Artık izlenmeyen maçlar bellekten */
    for (const no of eksikler.keys()) if (!maclar.has(no)) { eksikler.delete(no); zaman.delete(no); }
}

/* Maçın eksikleri [ev, dep] (yoksa null) */
const liste = (no, ev, dep) => {
    const e = eksikler.get(no);
    return e && (e[ev] || e[dep]) ? [e[ev] || [], e[dep] || []] : null;
};

module.exports = { adim, liste };
