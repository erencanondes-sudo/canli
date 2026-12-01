/*
 * MUHTEMEL 11 VE EKSİK OYUNCULAR: başlamamış maçlar (bugün ve sonraki günler), kadro veren ligler.
 * Sonuç günün maç bilgisi dosyasına (bilgi/{gün}.json, 5. ve 6. alan) yazılır; sunucu/VERITABANI.md → "Muhtemel 11".
 *
 *   Eksik oyuncular: API-Football /injuries?ids= (20 maç bir istekte): bugünün maçları EKSIK_BUGUN'de, diğerleri EKSIK_DIGER'de bir.
 *     Maç başına takım başına [ad, "e" (oynamayacak) | "s" (şüpheli), neden].
 *   Tahmin: takımın son lig maçının (kupa türü olmayan; millî takımlarda son maçı) ilk 11'i ve dizilişi (maç içeriğinden:
 *     sunucudaki maç ya da R2 mac/{no}.json); takım dosyasından (R2 takim/{takım}-{sezon}.json; bu sezon yoksa geçen sezon) bulunur.
 *     Oynamayacak eksikler ve o maçta kırmızı kart görenler çıkarılır; yerine o maçın yedeklerinden aynı mevkide (yoksa herhangi)
 *     bu sezon en çok dakika almış oyuncu, çıkanın sahadaki yerine. Maç başına TAHMIN_YENILE'de bir yeniden hesaplanır.
 *   Her turda en fazla MUHTEMEL_TUR_OKUMA R2 okuması; API hakkı azaldıysa eksikler çekilmez.
 */

const A = require('./ayarlar');
const api = require('./api');
const B = require('./bicim');
const depo = require('./depo');
const takim = require('./takim');

const eksikler = new Map();      /* maç no → { takım no: [[ad, tür, neden], ...] } */
const eksikZaman = new Map();    /* maç no → eksiklerinin son çekilişi (ms) */
const tahminler = new Map();     /* maç no → { at, k: [ev, dep] } (takım tahmini: [diziliş, [[forma, ad, mevki, yer], ...]] | null) */
const takimDosyalari = new Map(); /* "takım-sezon" → { at, m } (m: dosyanın maçları; dosya yoksa null) */
const kadrolar = new Map();      /* maç no → kadro ([ev, dep]; R2'deki maç içeriği değişmez) */

const SAAT_MS = 3600000;

/* Maçların eksik oyuncuları (en fazla 20 maç) */
async function eksikCek(nolar) {
    const liste = await api.istek('/injuries?ids=' + nolar.join('-'));
    const bulunan = new Map(nolar.map(no => [no, {}]));
    for (const r of liste) {
        if (!r.fixture || !r.team || !r.player || !r.player.name || !bulunan.has(r.fixture.id)) continue;
        const mac = bulunan.get(r.fixture.id);
        (mac[r.team.id] = mac[r.team.id] || []).push([B.ad(r.player.name), r.player.type === 'Missing Fixture' ? 'e' : 's', r.player.reason || '']);
    }
    bulunan.forEach((mac, no) => {
        eksikler.set(no, mac);
        eksikZaman.set(no, Date.now());
    });
}

/* Okuma sayacı: turda en fazla MUHTEMEL_TUR_OKUMA R2 okuması */
let okuma = 0;

async function takimDosyasi(takimNo, sezon) {
    const anahtar = takimNo + '-' + sezon;
    const eski = takimDosyalari.get(anahtar);
    if (eski && Date.now() - eski.at < SAAT_MS) return eski.m;
    if (okuma >= A.MUHTEMEL_TUR_OKUMA) return undefined;
    okuma++;
    const dosya = await depo.oku('takim/' + anahtar + '.json');
    takimDosyalari.set(anahtar, { at: Date.now(), m: dosya ? dosya.m : null });
    return dosya ? dosya.m : null;
}

async function kadroOku(no, kadroBul) {
    const canli = kadroBul(no);
    if (canli) return canli;
    if (kadrolar.has(no)) return kadrolar.get(no);
    if (okuma >= A.MUHTEMEL_TUR_OKUMA) return undefined;
    okuma++;
    const icerik = await depo.oku('mac/' + no + '.json');
    const kadro = icerik && icerik.kadro || null;
    kadrolar.set(no, kadro);
    return kadro;
}

/*
 * Takımın tahmini (undefined: okuma hakkı bitti, sonraki turda). k: tahmin edilen maç; taraf 0 ev, 1 dep.
 * kupa(lig): lig kupa türü mü; kadroBul(no): sunucudaki maçın kadrosu (yoksa null).
 */
async function takimTahmini(k, taraf, kupa, kadroBul) {
    const takimNo = taraf ? k.f.teams.away.id : k.f.teams.home.id;
    const milli = takim.MILLI.has(k.f.league.id);
    const sezon = milli ? Number(k.gun.slice(0, 4)) : k.f.league.season;

    /* Son lig maçı: bu sezonun dosyasında yoksa geçen sezonunkinde */
    let son = null;
    let satirlar = null;
    for (const s of [sezon, sezon - 1]) {
        const m = await takimDosyasi(takimNo, s);
        if (m === undefined) return undefined;
        if (!m) continue;
        const liste = Object.entries(m).filter(([, r]) => milli || !kupa(r.l)).sort(([, a], [, b]) => (b.g + b.z).localeCompare(a.g + a.z));
        if (liste.length) {
            son = liste[0];
            satirlar = Object.values(m);
            break;
        }
    }
    if (!son) return null;

    const [no, satir] = son;
    const kadro = await kadroOku(Number(no), kadroBul);
    if (kadro === undefined) return undefined;
    const bizim = kadro && kadro[satir.y];
    if (!bizim || !bizim[0] || !bizim[2] || bizim[2].length !== 11) return null;

    /* Çıkanlar: oynamayacak eksikler ve o maçta kırmızı kart görenler */
    const cikan = new Set(((eksikler.get(k.f.fixture.id) || {})[takimNo] || []).filter(e => e[1] === 'e').map(e => e[0]));
    (satir.kr || []).filter(r => r[2] === 0 && r[3]).forEach(r => cikan.add(r[3]));

    /* Bu sezon oynadığı dakikalar (takım dosyasındaki bütün maçlar) */
    const dakika = new Map();
    satirlar.forEach(r => Object.entries(r.o || {}).forEach(([ad, d]) => dakika.set(ad, (dakika.get(ad) || 0) + (d[0] || 0))));

    const yedek = (bizim[3] || []).filter(p => !cikan.has(p[1])).sort((a, b) => (dakika.get(b[1]) || 0) - (dakika.get(a[1]) || 0));
    const ilk = bizim[2].map(p => {
        if (!cikan.has(p[1])) return p;
        let i = yedek.findIndex(y => y[2] === p[2]);
        if (i < 0 && p[2] !== 'G') i = yedek.findIndex(y => y[2] !== 'G');
        if (i < 0) return null;
        const [gelen] = yedek.splice(i, 1);
        return [gelen[0], gelen[1], gelen[2], p[3]];
    }).filter(Boolean);
    return [bizim[0], ilk];
}

/*
 * Her turda (index.js): maclar (sunucunun maçları), bugun (bugünün adı), secili(k): tahmini yapılacak maç mı (başlamamış, kadro veren lig,
 * bugün ya da sonraki günler), kupa(lig): kupa türü mü, kadroBul(no): sunucudaki maçın kadrosu.
 */
async function adim({ maclar, bugun, secili, kupa, kadroBul }) {
    okuma = 0;
    const sira = [...maclar.values()].filter(secili).sort((a, b) => a.f.fixture.timestamp - b.f.fixture.timestamp);

    /* Eksik oyuncular: zamanı gelen maçlar 20'şerli, turda en fazla EKSIK_TUR_ISTEK istek (API hakkı azaldıysa hiç) */
    if (!api.yedekte()) {
        const gelen = sira.filter(k => Date.now() - (eksikZaman.get(k.f.fixture.id) || 0) >= (k.gun === bugun ? A.EKSIK_BUGUN : A.EKSIK_DIGER))
            .map(k => k.f.fixture.id);
        for (let i = 0; i < gelen.length && i < A.EKSIK_TUR_ISTEK * 20; i += 20) {
            try {
                await eksikCek(gelen.slice(i, i + 20));
            } catch (e) {
                console.error('Eksik oyuncular çekilemedi: ' + e.message);
                break;
            }
        }
    }

    /* Tahminler: yakın maçlar önce; eskiyenler yeniden */
    for (const k of sira) {
        const no = k.f.fixture.id;
        const eski = tahminler.get(no);
        if (eski && Date.now() - eski.at < A.TAHMIN_YENILE) continue;
        if (okuma >= A.MUHTEMEL_TUR_OKUMA) break;
        try {
            const ev = await takimTahmini(k, 0, kupa, kadroBul);
            const dep = ev === undefined ? undefined : await takimTahmini(k, 1, kupa, kadroBul);
            if (dep === undefined) break;
            tahminler.set(no, { at: Date.now(), k: [ev, dep] });
        } catch (e) {
            console.error('Muhtemel 11 hesaplanamadı (' + no + '): ' + e.message);
            tahminler.set(no, { at: Date.now(), k: [null, null] });
        }
    }

    /* Artık izlenmeyen maçlar bellekten */
    for (const no of tahminler.keys()) if (!maclar.has(no)) tahminler.delete(no);
    for (const no of eksikler.keys()) if (!maclar.has(no)) { eksikler.delete(no); eksikZaman.delete(no); }
}

/* Maçın tahmini [ev, dep] (yoksa null) */
const tahmin = no => {
    const t = tahminler.get(no);
    return t && (t.k[0] || t.k[1]) ? t.k : null;
};

/* Maçın eksikleri [ev, dep] (yoksa null) */
const eksik = (no, ev, dep) => {
    const e = eksikler.get(no);
    return e && (e[ev] || e[dep]) ? [e[ev] || [], e[dep] || []] : null;
};

module.exports = { adim, tahmin, eksik };
