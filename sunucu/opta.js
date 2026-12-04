/*
 * OPTA İSTATİSTİKLERİ (ESPN'in takım ayrıntısından; yalnızca ayarlar.js → OPTA_LIGLER): ceza sahasında topla buluşma,
 * kaçırılan büyük şans, direkten dönen top. Maç içeriğinin istatistiğinde 19, 20, 21. sıra (VERITABANI.md → "İstatistik
 * sırası"); takım dosyasına istatistikle birlikte geçer. İstekler espn.js'in sırasından (saniyede en fazla 1).
 *
 * Canlı (tur, her turda; tur beklemez): canlı maçta OPTA_CANLI'da bir, maç bitince OPTA_SON sonra son kez (sunucu açılınca
 *   bitmiş görülen maçta da bir kez). Değer değişince maç içeriği yeniden yazılır (degisti, index.js).
 * Geçmiş (gecmis, sunucu açılınca bir kez, sıra boşken): ligin bu sezon biten maçlarından R2'deki içeriğinde bu sayılar
 *   olmayanlar (dün ve bugünün maçları canlıdaki gibi). ESPN'in o günkü maç listesi (gün başına 1 istek) + maç başına 2 istek;
 *   maçın içeriği (R2 mac/) ve iki takımın dosyasındaki satırın istatistiği güncellenir.
 * ESPN'in maçı bizimkine bağlanır: başlama saati en fazla 15 dk farklı, iki takım adı da benzer (espn.js → benzerlik).
 * Hafızada yalnızca maç no → ESPN maç / takım numaraları ve son değerler (dünden eski maçlar unutulur); diske yalnızca maç
 * içeriği ve takım dosyası.
 */

const A = require('./ayarlar');
const depo = require('./depo');
const espn = require('./espn');
const takim = require('./takim');

const SITE = 'https://site.api.espn.com/apis/site/v2/sports/soccer/';
const CEKIRDEK = 'https://sports.core.api.espn.com/v2/sports/soccer/leagues/';
const ALANLAR = ['touchesInOppBox', 'bigChanceMissed', 'hitWoodwork'];
const SAAT_PAYI = 15 * 60;
const LISTE_YENILE = 10 * 60000;   /* eşleşmeyen maç için ESPN'in listesi en sık bu aralıkla yeniden */
const BITTI = new Set(['FT', 'AET', 'PEN']);
const CANLI = new Set(['1H', 'HT', '2H', 'ET', 'BT', 'P', 'LIVE']);

const KOD = new Map(A.OPTA_LIGLER.map(l => [l.no, l.kod]));

const esp = new Map();      /* maç no → { e: ESPN maç no, t: [ev, dep ESPN takım no] } */
const deger = new Map();    /* maç no → [[topla buluşma, kaçırılan büyük şans, direk], [...]] (ev, dep) */
const zaman = new Map();    /* maç no → son çekiş (ms) */
const son = new Set();      /* bitişten sonra son kez çekilen maçlar */
const listeler = new Map(); /* "kod tarih" → { z: çekiş (ms), olaylar } (kısa süre; eşleşmeyen maç için) */
let sonHata = 0;

function hataYaz(e) {
    if (Date.now() - sonHata < 60000) return;
    sonHata = Date.now();
    console.error('Opta: ' + e.message);
}

/* ESPN'in liste günü (ABD saatine yakın: başlama − 5 saat) ve UTC günü */
const tarih = ms => new Date(ms).toISOString().slice(0, 10).replace(/-/g, '');
const tarihler = ts => [...new Set([tarih((ts - 5 * 3600) * 1000), tarih(ts * 1000)])];

async function liste(kod, gun, oncelik) {
    const anahtar = kod + ' ' + gun;
    const l = listeler.get(anahtar);
    if (l && Date.now() - l.z < LISTE_YENILE) return l.olaylar;
    const v = await espn.sirayla(SITE + kod + '/scoreboard?dates=' + gun, oncelik);
    listeler.set(anahtar, { z: Date.now(), olaylar: v.events || [] });
    return v.events || [];
}

/* ESPN'in maçı: ts başlama (sn), adlar [ev, dep] (bizim adlar) */
async function bul(kod, ts, adlar, oncelik) {
    let enIyi = null;
    let puan = 0;
    for (const gun of tarihler(ts)) {
        for (const e of await liste(kod, gun, oncelik)) {
            if (Math.abs(Date.parse(e.date) / 1000 - ts) > SAAT_PAYI) continue;
            const c = (e.competitions || [])[0] || {};
            const taraf = side => (c.competitors || []).find(x => x.homeAway === side) || {};
            const [ev, dep] = [taraf('home'), taraf('away')];
            const p = [espn.benzerlik((ev.team || {}).displayName, adlar[0]), espn.benzerlik((dep.team || {}).displayName, adlar[1])];
            if (p[0] && p[1] && p[0] + p[1] > puan) {
                enIyi = { e: e.id, t: [String((ev.team || {}).id || ''), String((dep.team || {}).id || '')] };
                puan = p[0] + p[1];
            }
        }
        if (enIyi) break;
    }
    return enIyi;
}

/* İki takımın değerleri ya da null (ESPN bu maçta vermiyorsa) */
async function cek(kod, m, oncelik) {
    const taraf = async takimNo => {
        const v = await espn.sirayla(CEKIRDEK + kod + '/events/' + m.e + '/competitions/' + m.e + '/competitors/' + takimNo + '/statistics', oncelik);
        const s = {};
        for (const c of ((v.splits || {}).categories || [])) for (const x of c.stats || []) s[x.name] = x.value;
        return ALANLAR.map(a => typeof s[a] === 'number' ? s[a] : null);
    };
    const d = [await taraf(m.t[0]), await taraf(m.t[1])];
    return d.flat().some(v => v !== null) ? d : null;
}

/* İstatistiğe (iki takımınki de varsa) 19–21. sıra eklenir */
function ekle(ist, d) {
    if (!d || !ist || !ist[0] || !ist[1]) return ist;
    return [0, 1].map(t => {
        const s = ist[t].slice(0, 19);
        while (s.length < 19) s.push(null);
        return s.concat(d[t]);
    });
}

/* Maç içeriği kurulurken (index.js): maçın bilinen değerleri istatistiğe */
const icerigeEkle = (no, ist) => ekle(ist, deger.get(no));

/* ---------- Canlı ---------- */

let canliCalisiyor = false;

/* maclar: index.js'in maçları; durumu(k): gösterilen durum; degisti(no): değerler değişti (içerik yeniden yazılır) */
function tur(maclar, durumu, degisti) {
    if (canliCalisiyor) return;
    canliCalisiyor = true;
    (async () => {
        for (const [no, k] of maclar) {
            const kod = KOD.get(k.f.league.id);
            if (!kod) continue;
            const d = durumu(k);
            const simdi = Date.now();
            const gerek = CANLI.has(d) ? simdi - (zaman.get(no) || 0) >= A.OPTA_CANLI :
                BITTI.has(d) && !son.has(no) && (!k.bitis || simdi - k.bitis * 1000 >= A.OPTA_SON);
            if (!gerek) continue;
            try {
                if (!esp.has(no)) {
                    const m = await bul(kod, k.f.fixture.timestamp, [k.f.teams.home.name, k.f.teams.away.name], 1);
                    if (!m) {
                        zaman.set(no, simdi);
                        continue;
                    }
                    esp.set(no, m);
                }
                zaman.set(no, simdi);
                const yeni = await cek(kod, esp.get(no), 1);
                if (BITTI.has(d)) son.add(no);
                if (yeni && JSON.stringify(yeni) !== JSON.stringify(deger.get(no))) {
                    deger.set(no, yeni);
                    degisti(no);
                }
            } catch (e) {
                hataYaz(e);
            }
        }
    })().catch(hataYaz).finally(() => { canliCalisiyor = false; });
}

/* Takip edilmeyen maçlar unutulur */
function unut(gecerli) {
    for (const harita of [esp, deger, zaman]) for (const no of harita.keys()) if (!gecerli(no)) harita.delete(no);
    for (const no of son) if (!gecerli(no)) son.delete(no);
    const eski = Date.now() - LISTE_YENILE;
    for (const [a, l] of listeler) if (l.z < eski) listeler.delete(a);
}

/* ---------- Geçmiş maçlar (sunucu açılınca bir kez) ---------- */

const gecmisBiten = new Set();   /* bu açılışta işlenen sezonlar ("lig-yıl") */
let gecmisCalisiyor = false;

/* Sezon satırından başlama (sn): gün + "HHMM" (Türkiye saati; "+": ertesi takvim günü) */
function baslama(gun, saat) {
    const m = /^(\d\d)(\d\d)(\+?)$/.exec(saat || '');
    if (!m) return null;
    return Date.parse(gun + 'T' + m[1] + ':' + m[2] + ':00+03:00') / 1000 + (m[3] ? 86400 : 0);
}

/*
 * sezonlar: sezon.js → devamEdenler(); adlar(takım no): takımın adı; dun: dünün günü (dün ve sonrası R2'de değil).
 */
function gecmis(sezonlar, adlar, dun) {
    if (gecmisCalisiyor) return;
    const is = sezonlar.find(s => KOD.has(Number(s.anahtar.split('-')[0])) && !gecmisBiten.has(s.anahtar));
    if (!is) return;
    gecmisCalisiyor = true;
    (async () => {
        const lig = Number(is.anahtar.split('-')[0]);
        const kod = KOD.get(lig);
        let yazilan = 0;
        const maclar = is.biten.map(no => {
            const p = (is.satirlar[no] || '').split(',');
            return { no: Number(no), gun: p[0], ts: baslama(p[0], p[5]), takimlar: [Number(p[3]), Number(p[4])] };
        }).filter(m => m.gun && m.gun < dun && m.ts).sort((a, b) => b.ts - a.ts);

        for (const m of maclar) {
            try {
                const icerik = await depo.oku('mac/' + m.no + '.json');
                const ist = icerik && icerik.istatistik;
                if (!ist || !ist[0] || !ist[1] || ist[0].length > 19) continue;
                const e = await bul(kod, m.ts, m.takimlar.map(t => adlar(t) || ''), 2);
                if (!e) continue;
                const d = await cek(kod, e, 2);
                if (!d) continue;
                icerik.istatistik = ekle(ist, d);
                await depo.yukle('mac/' + m.no + '.json', JSON.stringify(icerik));
                await takim.istatistikYaz({ no: m.no, lig, gun: m.gun, sezon: is.yil, takimlar: m.takimlar }, icerik.istatistik);
                yazilan++;
            } catch (e) {
                hataYaz(e);
            }
        }
        listeler.clear();
        gecmisBiten.add(is.anahtar);
        if (yazilan) console.log('Opta geçmiş ' + is.anahtar + ': ' + yazilan + ' maç');
    })().catch(hataYaz).finally(() => { gecmisCalisiyor = false; });
}

module.exports = { tur, gecmis, icerigeEkle, unut };
