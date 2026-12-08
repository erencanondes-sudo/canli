/*
 * ARALARINDAKİ MAÇLAR: başlamamış maçların iki takımının son 5 karşılaşması (API-Football /fixtures/headtohead), R2 h2h/{küçük takım no}-{büyük}.json
 * (yalnızca sunucu okur: yeniden açılınca API'ye sorulmasın diye). Site günün maç bilgisi dosyasından (bilgi/{gün}.json) alır.
 * sunucu/VERITABANI.md → "Aralarındaki maçlar".
 *   Dosya: { g: yazma anı (ms), m: [[başlama (sn), lig no, lig adı, ev, dep, ev gol, dep gol, durum, maç no], ...] }: yalnızca bitmiş
 *          maçlar, en yeni önce; durum yalnızca uzatmada (AET) ya da penaltılarla (PEN) bitende, yoksa "". Maç numarası olmayan eski dosya
 *          (sitede satıra dokununca maç açılsın diye) yeniden çekilir.
 *   Ne zaman: maç fikstürde ilk görülünce (bugün ve sonraki 7 gün). İkilinin dosyası H2H_YENILE'den yeniyse istek atılmaz;
 *   ikilinin aralarındaki maç bitince (sonraki maçları da fikstürdeyse) yeniden çekilir.
 *   Her turda en fazla H2H_TUR_ISTEK istek ve H2H_TUR_OKUMA dosya okuması; API hakkı azaldıysa hiç (canlı skoru bekletmez).
 */

const A = require('./ayarlar');
const api = require('./api');
const depo = require('./depo');

const BITTI = new Set(['FT', 'AET', 'PEN']);

const ikililer = new Map();   /* "küçük-büyük" → 'bak' (dosyaya bakılacak) | 'cek' (API'den çekilecek) | 'tamam' */
const listeler = new Map();   /* "küçük-büyük" → aralarındaki maçlar (dosyanın m'si) */

const anahtar = (a, b) => a < b ? a + '-' + b : b + '-' + a;

/* Fikstürdeki başlamamış maçın takımları (her turda; yeni ikili sıraya girer, eklenme sırasıyla işlenir) */
function goruldu(ev, dep) {
    const k = anahtar(ev, dep);
    if (!ikililer.has(k)) ikililer.set(k, 'bak');
}

/* İki takım arasındaki maç bitti: ikilinin başka maçı fikstürdeyse dosyası yeniden çekilir */
function oynandi(ev, dep) {
    const k = anahtar(ev, dep);
    if (ikililer.has(k)) ikililer.set(k, 'cek');
}

async function cek(k) {
    const liste = await api.istek('/fixtures/headtohead?h2h=' + k + '&last=10');
    const m = liste.filter(f => BITTI.has(f.fixture.status.short) && f.goals.home !== null)
        .sort((a, b) => b.fixture.timestamp - a.fixture.timestamp).slice(0, 5)
        .map(f => {
            return [f.fixture.timestamp, f.league.id, f.league.name, f.teams.home.id, f.teams.away.id, f.goals.home, f.goals.away,
                f.fixture.status.short !== 'FT' ? f.fixture.status.short : '', f.fixture.id];
        });
    listeler.set(k, m);
    depo.yaz('h2h/' + k + '.json', JSON.stringify({ g: Date.now(), m }));
}

/* İki takımın aralarındaki maçlar (henüz bilinmiyorsa null) */
const liste = (ev, dep) => listeler.get(anahtar(ev, dep)) || null;

/* Her turda (index.js) */
async function adim() {
    if (api.yedekte()) return;
    let istek = 0;
    let okuma = 0;

    for (const [k, durum] of ikililer) {
        if (istek >= A.H2H_TUR_ISTEK && okuma >= A.H2H_TUR_OKUMA) break;

        if (durum === 'bak' && okuma < A.H2H_TUR_OKUMA) {
            okuma++;
            try {
                const dosya = await depo.oku('h2h/' + k + '.json');
                if (dosya) listeler.set(k, dosya.m);
                const numarali = dosya && dosya.m.every(m => m.length >= 9);
                ikililer.set(k, numarali && Date.now() - dosya.g < A.H2H_YENILE ? 'tamam' : 'cek');
            } catch (e) {
                console.error('Aralarındaki maçlar okunamadı (' + k + '): ' + e.message);
            }
        }

        if (ikililer.get(k) === 'cek' && istek < A.H2H_TUR_ISTEK) {
            istek++;
            try {
                await cek(k);
                ikililer.set(k, 'tamam');
            } catch (e) {
                console.error('Aralarındaki maçlar çekilemedi (' + k + '): ' + e.message);
            }
        }
    }
}

module.exports = { goruldu, oynandi, adim, liste };
