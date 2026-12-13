/*
 * Canlı skor sunucusu.
 * Canlı saatlerde (12:30–01:00) 15 sn'de bir tur, dışında 1 dk'da bir (ayarlar.js):
 *   1. Gerekirse fikstür (dün, bugün ve 7 gün ileri) ve liglerin veri kapsamı
 *   2. Canlı maç varsa canlı skor + olaylar
 *   3. Dakikada bir detay (istatistik, kadro), maç sonları ve düzeltmeler
 *   4. Değişenleri yaz: takım adları ve lig bilgisi (R2); gün listesi (gün odası + R2, değişince; hızlı kaynağın golünde de);
 *      Özet (değişen maçlar gün odasına; R2'ye OZET_R2_ARALIK'ta bir, sıkıştırılmış);
 *      maç içeriği (maçın gün odası; gün dünden eski olunca içerikler R2'ye taşınır, oda boşaltılır)
 *   5. Maçta olay olduysa zili açık cihazlara bildirim (bildirim.js; gol ve iptal hızlı kaynaktan da);
 *      yorumlardaki @rumuz yanıt bildirimleri bildirim kuyruğu odasından gelir
 *   ESPN_LIGLER'deki liglerde ESPN ikinci kaynak (espn.js): skor, durum, olaylar ve istatistik API'ninkiyle birleştirilir.
 *   Puan durumu (puan.js): ligde maç bitince ve günde bir, R2 puan/{lig}.json.
 *   Başlamamış maçların bilgisi (stat, şehir, hakem, aralarındaki maçlar: karsilasma.js, eksik oyuncular: eksik.js)
 *   gün listesiyle R2 bilgi/{gün}.json.
 *   6. Sırası gelen sezon işi (sezon.js: sezonlar.txt'deki liglerin sezon maçları ve içerikleri R2'ye, turda birkaç istek)
 * Yönetim sayfasından (Firestore): elle/{maç} kilidi API'nin skorunun / durumunun yerine geçer; istek/{...} maçı yeniden çektirir
 *   ya da hızlı kaydı sildirir; analiz_dizin/futbol'daki surum gün odasına aktarılır.
 * Hızlı kaynak (bilgisayardaki program) gün odasına kendisi yazar; sunucu dün ve bugünün odasını dinleyerek öğrenir.
 */

const A = require('./ayarlar');
const api = require('./api');
const B = require('./bicim');
const db = require('./veritabani');
const depo = require('./depo');
const oda = require('./oda');
const sezon = require('./sezon');
const bildirim = require('./bildirim');
const oran = require('./oran');
const espn = require('./espn');
const opta = require('./opta');
const puan = require('./puan');
const takim = require('./takim');
const logo = require('./logo');
const karsilasma = require('./karsilasma');
const eksik = require('./eksik');
const zil = require('./zil');

const CANLI = new Set(['1H', 'HT', '2H', 'ET', 'BT', 'P', 'SUSP', 'INT', 'LIVE']);
/* Duraklatılan maç (askıya alındı / kesintiye uğradı): saatlerce böyle kalabilir; ayrıntısı DURAK_ARALIK'ta bir çekilir */
const DURAK = new Set(['SUSP', 'INT']);
const BITTI = new Set(['FT', 'AET', 'PEN']);
const OYNANMAYACAK = new Set(['PST', 'CANC', 'ABD', 'AWD', 'WO']);

const LIG_NO = A.LIGLER.map(l => l.no);
const LIG_SIRA = new Map(LIG_NO.map((no, i) => [no, i]));
const detayli = new Map(LIG_NO.map(no => [no, true]));   /* lig → kadro / istatistik veriyor mu */
const kupa = new Set();      /* türü kupa olan ligler (API'nin lig bilgisinden; puan sekmesinde eşleşmeler) */
const ligSezon = new Map();  /* lig → API'nin güncel sezonu (takım dosyasının adındaki sezon; site maç öncesi istatistikte) */
const ligSezonAdi = new Map(); /* lig → güncel sezonun adı: "2026-2027" ya da takvim yılıyla oynayan ligde "2026" (sezonlar.txt'deki "güncel") */

/*
 * Takip edilen maçlar: no → { f, gun, gun2 (sabah maçının kendi takvim günü), devre { kod, bas }, olaylar, apiOlaylar, bitis, sonHal,
 *   duzeltildi, kadro, kadroDeneme, kontrol, durakDeneme (duraklatılan maçta son ayrıntı isteği), detayF (son ayrıntı cevabı), ESPN liglerinde sayac, kirmizi, apiGorulme (espn.js) }
 * f ve olaylar gösterilen haldir: ESPN liglerinde API'ninkiyle ESPN'inki birleşmiş (apiOlaylar: API'nin olayları).
 */
const maclar = new Map();

const zaman = { fikstur: {}, kapsam: 0, detay: 0, durum: 0 };
let sonCanli = null;
let sonHata = null;
let hazirGunler = [];   /* fikstürü bu açılışta çekilmiş, yazılabilen günler */

/*
 * YÖNETİM SAYFASI (Firestore'a yazar, sunucu dinler)
 *   elle/{maç}: { s: "2-1", d?: "FT", o?: "[olaylar]", t } kilit. Kilit durdukça maçın skoru (ve verildiyse durumu, olayları) API'den değil buradan;
 *     kilitli maç için bildirim gönderilmez. Kilit konunca, değişince ve kalkınca maç API'den yeniden çekilir (maç odası / R2 düzelsin);
 *     konunca maçın hızlı kaydı da silinir (hızlı skor kilidin önüne geçmesin).
 *   istek/{tür}_{maç}: { tur, mac } tür: yenile (maç bir sonraki turda API'den yeniden çekilir), hizli_sil (maçın hızlı kaydı silinir);
 *     istek/hizli_sil_hepsi: bütün hızlı kayıtlar silinir. İş bitince istek silinir (yönetim sayfası bunu bekler).
 *   analiz_dizin/futbol → surum: analiz dosyası yüklenince; gün odasına (v.analiz) aktarılır.
 */
const elle = new Map();      /* maç no → { s, d, o } */
const yenilenecek = new Set();
const yenileIstek = new Map();   /* maç no → silinecek istek belgesi */
let analizSurum = null;

function elleUygula(f) {
    const kilit = elle.get(f.fixture.id);
    if (!kilit) return;
    const m = /^(\d+)-(\d+)$/.exec(kilit.s || '');
    if (m) f.goals = { home: Number(m[1]), away: Number(m[2]) };
    if (kilit.d) f.fixture.status.short = kilit.d;
}

/* Kilitteki olaylar (yönetim sayfasında düzenlendiyse) */
function elleOlaylar(no) {
    const kilit = elle.get(no);
    if (!kilit || !kilit.o) return null;
    try {
        return JSON.parse(kilit.o);
    } catch (e) {
        return null;
    }
}

function yonetimDinle() {
    db.koleksiyonDinle('elle', (ad, veri) => {
        const no = Number(ad);
        const k = maclar.get(no);
        if (veri) {
            elle.set(no, veri);
            if (k) {
                elleUygula(k.f);
                k.olaylar = elleOlaylar(no) || k.olaylar;
                if (BITTI.has(durumu(k)) && !k.bitis) macBitti(k);
            }
            hizliSilMac(no);
        } else {
            elle.delete(no);
        }
        yenilenecek.add(no);
    });

    db.koleksiyonDinle('istek', (ad, veri) => {
        if (!veri) return;
        const no = Number(veri.mac);
        if (veri.tur === 'yenile' && no) {
            yenilenecek.add(no);
            yenileIstek.set(no, ad);
            return;
        }
        if (veri.tur === 'hizli_sil' && no) hizliSilMac(no);
        /* Logo kapat / aç (şikâyet): { tur: "logo_kapat" | "logo_ac", takim } */
        if (veri.tur === 'logo_kapat' || veri.tur === 'logo_ac')
            logo.kapat(veri.takim, veri.tur === 'logo_kapat').catch(e => console.error('Logo kapatılamadı: ' + e.message));
        if (ad === 'hizli_sil_hepsi') [...hizliGunleri.keys()].forEach(no => hizliSilMac(no));
        db.sil('istek/' + ad).catch(e => console.error('İstek silinemedi (' + ad + '): ' + e.message));
    });

    db.belgeDinle('analiz_dizin/futbol', veri => { analizSurum = veri && veri.surum || null; });
}

/* İstenen maçlar API'den yeniden çekilir (canlı listedeki eski hal de geçilir), sonra istek silinir */
async function yenile() {
    const nolar = [...yenilenecek];
    nolar.forEach(no => { const k = maclar.get(no); if (k) k.kontrol = true; });
    await detayCek(nolar);
    for (const no of nolar) {
        yenilenecek.delete(no);
        if (yenileIstek.has(no)) await db.sil('istek/' + yenileIstek.get(no));
        yenileIstek.delete(no);
    }
    console.log('Yeniden çekildi: ' + nolar.join(', '));
}

const simdi = () => Math.floor(Date.now() / 1000);
const gunAdi = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: A.SAAT_DILIMI });
const durumu = k => k.f.fixture.status.short;
const SAAT = '&timezone=' + A.SAAT_DILIMI;

/* Türkiye saatine göre canlı saatlerde miyiz? (aralık gece yarısını geçebilir) */
function canliSaatte() {
    const saat = new Date().toLocaleTimeString('en-GB', { timeZone: A.SAAT_DILIMI, hour: '2-digit', minute: '2-digit' });
    const [bas, son] = A.CANLI_SAAT;
    return bas <= son ? saat >= bas && saat <= son : saat >= bas || saat <= son;
}

const turAraligi = () => canliSaatte() ? A.TUR_ARALIK : A.BEKLEME_ARALIK;

/*
 * GÜN TANIMI (sitede de aynı)
 *   Maçın günü  = başlama saati − 7 saat: 00:00–06:59 başlayan maç önceki günün listesindedir.
 *   "Bugün"     = şu an − 4 saat: gün 04:00'te değişir.
 *   04:00–06:59 başlayan ("sabah") maç kendi takvim gününün listesine de yazılır.
 */
const SAAT_MS = 3600000;
const macGunu = ts => gunAdi(ts * 1000 - A.GUN_KAYMA * SAAT_MS);
const takvimGunu = ts => gunAdi(ts * 1000);
const saatTR = ts => Number(new Date(ts * 1000).toLocaleTimeString('en-GB', { timeZone: A.SAAT_DILIMI, hour: '2-digit', hour12: false }));

/* Dün, bugün ve ILERI_GUN gün ileri */
function gunler() {
    const n = Date.now() - A.BUGUN_KAYMA * SAAT_MS;
    const liste = [];
    for (let i = -1; i <= A.ILERI_GUN; i++) liste.push(gunAdi(n + i * 864e5));
    return liste;
}

/* Bir sonraki takvim günü ("2026-11-02" → "2026-11-03") */
const sonrakiGun = gun => gunAdi(new Date(gun + 'T12:00:00Z').getTime() + 864e5);

/*
 * API'den gelen maçı kaydeder; olay içermeyen cevaplarda eski olayları korur.
 * Canlı maçın skoru, dakikası ve olayları yalnızca canlı istekten alınır
 * (fikstür ve ayrıntı cevapları geride kalabiliyor; skor geri gidip yanlış bildirim olmasın).
 */
function kaydet(f, canliIstek) {
    const no = f.fixture.id;
    let k = maclar.get(no);
    if (!k) {
        k = { olaylar: null, apiOlaylar: null, bitis: null, sonHal: false, duzeltildi: false, kadro: false, kadroDeneme: 0, kontrol: false };
        maclar.set(no, k);
    }
    /* Kadro gelince oyuncu adları saklanır (canlı listede kadro yok; olaylardaki adlar kadrodakine çevrilir).
       Canlı maçın ayrıntısında da (aşağıda kayıt yapılmasa da) saklanır. */
    const adlar = B.kadroAdlari(f);
    if (adlar.size) k.adlar = adlar;
    if (!canliIstek && k.f && CANLI.has(durumu(k)) && CANLI.has(f.fixture.status.short) && !k.kontrol)
        return k;
    elleUygula(f);
    k.f = f;
    const ts = f.fixture.timestamp;
    const sa = saatTR(ts);
    k.gun = macGunu(ts);
    k.gun2 = sa >= A.SABAH[0] && sa < A.SABAH[1] ? takvimGunu(ts) : null;
    if (f.events) k.apiOlaylar = B.olaylar(f, k.adlar || adlar);
    k.olaylar = elleOlaylar(no) || k.apiOlaylar;
    espn.apiAl(k);
    espnUygula(no, k);
    return k;
}

/* Maç bitti: bitiş anı; yeni bittiyse (sunucu açılırken görülen eski maçlar değil) ligin puan durumu birazdan yeniden çekilir */
function macBitti(k) {
    k.bitis = simdi();
    if (k.bitis - k.f.fixture.timestamp < 4 * 3600) puan.macBitti(k.f.league.id, k.f.league.season);
    karsilasma.oynandi(k.f.teams.home.id, k.f.teams.away.id);
}

/* Gösterilen hal (ESPN liglerinde iki kaynak birleşir), maç sonu ve bildirim */
function espnUygula(no, k) {
    espn.uygula(k, elle.has(no));
    if (BITTI.has(durumu(k)) && !k.bitis) macBitti(k);
    bildirim.kontrol(k.f, k.olaylar, canliSaatte() && !elle.has(no));
}

/* Maç içeriği: son ayrıntı cevabından (kadro, API istatistiği), istatistik ESPN'inkiyle birleşir (Opta liglerinde 19–21. sıra
   opta.js'ten); durum gösterilen hal */
function icerik(k, f, bitti) {
    const dokuman = B.macDokumani(f, bitti ? (k.olaylar || []) : null);
    dokuman.durum = durumu(k);
    dokuman.istatistik = opta.icerigeEkle(k.f.fixture.id, espn.istatistik(k, dokuman.istatistik));
    k.istatistik = dokuman.istatistik;
    if (k.momentum) dokuman.momentum = k.momentum;
    /* Devre arasındaki istatistik 1. yarı sayılır (devre arası boyunca son çekilen) */
    if (dokuman.durum === 'HT' && k.istatistik && k.istatistik[0] && k.istatistik[1])
        k.iy = k.istatistik.map(x => x.slice());
    const yari = k.yari || (k.iy && [k.iy, null]);
    if (yari) dokuman.yari = yari;
    return dokuman;
}

/*
 * YARILAR (maç içeriği yari: [1. yarı, 2. yarı | null], her biri [ev, dep] İstatistik sırasında): canlıda 1. yarı devre arasındaki
 * istatistik (k.iy), 2. yarı null (site toplamdan çıkarır). Maç bitince bir kez API'nin yarı istatistiği istenir
 * (/fixtures/statistics?half=true; 2024 sezonundan beri): ikisi de oradan (Opta 19–21: 1. yarı devre arasındakinden, 2. yarı
 * toplamdan çıkarılarak). Sunucu açılınca momentumYukle ile odadan geri okunur. Opta ve ESPN birleşmesi bundan etkilenmez.
 */
async function yariCek(k) {
    const no = k.f.fixture.id;
    try {
        const r = await api.istek('/fixtures/statistics?fixture=' + no + '&half=true');
        const taraflar = [k.f.teams.home.id, k.f.teams.away.id].map(id => (r || []).find(x => x.team && x.team.id === id));
        if (!taraflar[0] || !taraflar[1]) return;
        /* Yarı listelerinin alan adı: "1h" / "2h" geçen dizi (toplam "statistics") */
        const liste = (t, y) => {
            const ad = Object.keys(t).find(a => a !== 'statistics' && Array.isArray(t[a]) && a.includes(y + 'h'));
            return ad ? B.istatistikDizisi(t[ad]) : null;
        };
        const yari = [1, 2].map(y => taraflar.map(t => liste(t, y)));
        if (!yari[0][0] || !yari[0][1] || !yari[1][0] || !yari[1][1]) {
            console.warn('Yarı istatistiği yok (' + no + '): ' + Object.keys(taraflar[0]).join(', '));
            return;
        }
        [0, 1].forEach(t => [19, 20, 21].forEach(i => {
            const toplam = k.istatistik && k.istatistik[t] && k.istatistik[t][i];
            const ilk = k.iy && k.iy[t] && k.iy[t][i];
            if (toplam == null) return;
            yari[0][t][i] = ilk == null ? null : ilk;
            yari[1][t][i] = ilk == null ? null : toplam - ilk;
        }));
        k.yari = yari;
        if (k.detayF) {
            const dokuman = icerik(k, k.detayF, true);
            macGunleri(k).forEach(gun => oda.mac(gun, no, dokuman));
        }
    } catch (e) {
        console.error('Yarı istatistiği alınamadı (' + no + '): ' + e.message);
    }
}

/*
 * MOMENTUM (maç içeriği momentum: [[dakika, uzatma dakikası, ev − dep puanı], ...]): canlı maçta her API ayrıntısında
 * (DETAY_ARALIK, 2 dk) istatistiğin bir öncekine göre artışından. Puan: isabetli şut 3, ceza sahası içi şut +1, isabetsiz şut 1,5,
 * engellenen şut 1, korner 1, ofsayt 0,3, isabetli pas 0,02, topla oynama (oran − 50) ÷ 100 (çok az; oran maçın toplamı);
 * Opta liglerinde ceza sahasında topla buluşma 0,2,
 * kaçırılan büyük şans 2, direkten dönen 1. Devre arasında, penaltılarda eklenmez. Sunucunun belleğinde birikir, maç içeriğiyle
 * yazılır; sunucu açılınca odadan geri okunur (momentumYukle). Site çizer (yumuşatma, ölçek).
 */
/*
 * Sunucu açılınca (gün başına bir kez, maçlar listelenince): odadaki maç içeriklerinden momentum belleğe alınır; içerik yeniden
 * yazılırken silinmesin, canlı maçta kaldığı yerden sürsün (aradaki süre boş kalır)
 */
const momentumOkunan = new Set();

async function momentumYukle(gun) {
    try {
        const hepsi = await oda.macHepsi(gun);
        for (const [no, d] of Object.entries(hepsi || {})) {
            const k = maclar.get(Number(no));
            if (k && !k.momentum && d && Array.isArray(d.momentum)) k.momentum = d.momentum;
            if (k && d && Array.isArray(d.yari) && !k.iy) {
                k.iy = d.yari[0];
                if (d.yari[1]) k.yari = d.yari;
            }
        }
        momentumOkunan.add(gun);
    } catch (e) {
        console.error('Momentum okunamadı (' + gun + '): ' + e.message);
    }
}

const MOMENTUM = [[0, 3], [4, 1], [1, 1.5], [3, 1], [7, 1], [8, .3], [14, .02], [19, .2], [20, 2], [21, 1]];

function momentumAdim(k, f) {
    const ist = k.istatistik;
    const d = durumu(k);
    const s = f.fixture.status;
    if (!ist || !ist[0] || !ist[1] || !CANLI.has(d) || ['HT', 'BT', 'P'].includes(d) || !s.elapsed) return;
    const once = k.momentumOnce;
    k.momentumOnce = ist.map(x => x.slice());
    if (!once) return;
    const ek = s.extra || 0;
    const son = k.momentum && k.momentum[k.momentum.length - 1];
    if (son && son[0] * 100 + son[1] >= s.elapsed * 100 + ek) return;
    const puan = t => MOMENTUM.reduce((p, [i, w]) => p + Math.max(0, (ist[t][i] || 0) - (once[t][i] || 0)) * w, 0) +
        (ist[t][9] != null ? (ist[t][9] - 50) / 100 : 0);
    (k.momentum || (k.momentum = [])).push([s.elapsed, ek, Math.round((puan(0) - puan(1)) * 10) / 10]);
}

/*
 * Canlı maçın satırdaki istatistiği (sitede "Canlı" listesinin maç kartı): [topla oynama, şut, isabetli şut, korner, sarı kart, ofsayt],
 * her biri ev, dep (12 sayı). İki takımın istatistiği yoksa null. Sıra: VERITABANI.md → "İstatistik sırası"
 */
function canliIstatistik(k) {
    const ist = CANLI.has(durumu(k)) && k.istatistik;
    if (!ist || !ist[0] || !ist[1]) return null;
    return [9, 2, 0, 7, 10, 8].flatMap(i => [ist[0][i], ist[1][i]]);
}

/* ---------- API'den çekme ---------- */

async function kapsamCek() {
    for (const no of LIG_NO) {
        const r = await api.istek('/leagues?id=' + no + '&current=true');
        const kapsam = r[0] && r[0].seasons[0] && r[0].seasons[0].coverage.fixtures;
        if (kapsam) detayli.set(no, !!(kapsam.lineups || kapsam.statistics_fixtures));
        if (r[0] && r[0].seasons[0]) {
            const s = r[0].seasons[0];
            ligSezon.set(no, s.year);
            ligSezonAdi.set(no, String(s.start).slice(0, 4) !== String(s.end).slice(0, 4) ? s.year + '-' + (s.year + 1) : String(s.year));
        }
        if (r[0] && r[0].league.type === 'Cup') kupa.add(no);
        /* Lig numarasının doğruluğunu kontrol için API'deki adı */
        console.log('Lig ' + no + ': ' + (r[0] ? r[0].league.name + ' (' + r[0].country.name + ')' : 'BULUNAMADI') +
            (detayli.get(no) ? ', detaylı' : ', detaysız'));
    }
}

async function fiksturCek(gun) {
    const liste = await api.istek('/fixtures?date=' + gun + SAAT);
    let sayi = 0;
    const gelen = new Set();
    for (const f of liste) {
        if (!LIG_SIRA.has(f.league.id)) continue;
        const k = kaydet(f);
        gelen.add(f.fixture.id);
        sayi++;

        /* Sunucu yeniden açıldıysa: eski maçların düzeltmesi yapılmış sayılır */
        if (BITTI.has(f.fixture.status.short) && !k.sonHal && simdi() - f.fixture.timestamp > 6 * 3600) {
            k.duzeltildi = true;
        }
    }
    console.log('Fikstür ' + gun + ': ' + sayi + ' maç');

    /* Bu tarihte olup artık gelmeyen başlamamış maç: tarihi değişmiş (ertelenmiş) olabilir, numarasıyla sorulur */
    const gelmeyen = [...maclar].filter(([no, k]) => !gelen.has(no) && !ertelenen.has(no) &&
        takvimGunu(k.f.fixture.timestamp) === gun && (durumu(k) === 'NS' || durumu(k) === 'TBD')).map(([no]) => no);
    if (gelmeyen.length) await tasinanCek(gelmeyen);
}

/*
 * ERTELENEN MAÇ: tarihi değişen maç eski gününde "ertelendi" (API iptal / yarıda / hükmen dediyse o) olarak kalır,
 * yeni tarihinde normal listelenir. ertelenen: maç no → { gun, gun2, f (eski tarihli, durumu değiştirilmiş) }.
 * Bellekte tutulur (sunucu yeniden açılınca eski gündeki satır kalkar); ERTELENEN_SAKLA günden eskisi silinir.
 */
const ertelenen = new Map();
const ERTELENEN_SAKLA = 10;

async function tasinanCek(nolar) {
    for (let i = 0; i < nolar.length; i += 20) {
        const liste = await api.istek('/fixtures?ids=' + nolar.slice(i, i + 20).join('-') + SAAT);
        for (const f of liste) {
            const no = f.fixture.id;
            const k = maclar.get(no);
            if (!k) continue;
            const eski = k.f;
            const durum = f.fixture.status.short;
            if (takvimGunu(f.fixture.timestamp) !== takvimGunu(eski.fixture.timestamp)) {
                const yeniDurum = OYNANMAYACAK.has(durum) ? durum : 'PST';
                ertelenen.set(no, { gun: k.gun, gun2: k.gun2,
                    f: { ...eski, fixture: { ...eski.fixture, status: { ...eski.fixture.status, short: yeniDurum } } } });
                console.log('Ertelendi: ' + no + ' ' + eski.teams.home.name + ' - ' + eski.teams.away.name + ' → ' + takvimGunu(f.fixture.timestamp));
            }
            kaydet(f);
        }
    }
    const sinir = gunAdi(Date.now() - ERTELENEN_SAKLA * 864e5);
    for (const [no, e] of ertelenen) if (e.gun < sinir) ertelenen.delete(no);
}

/* Canlı maç var mı, ya da birazdan başlayacak maç var mı? */
function canliGerekli() {
    if (!canliSaatte()) return false;
    const t = simdi();
    for (const k of maclar.values()) {
        const d = durumu(k);
        const s = k.f.fixture.timestamp;
        if (CANLI.has(d)) return true;
        if ((d === 'NS' || d === 'TBD') && s <= t + 60 && s >= t - 4 * 3600) return true;
    }
    return false;
}

async function canliCek() {
    const liste = await api.istek('/fixtures?live=' + LIG_NO.join('-') + SAAT, true);
    const gelen = new Set();
    for (const f of liste) {
        if (!LIG_SIRA.has(f.league.id)) continue;
        kaydet(f, true);
        gelen.add(f.fixture.id);
    }

    /* Canlı listeden düşen maç: bitmiş olabilir, hemen detayına bakılır */
    for (const [no, k] of maclar) {
        if (CANLI.has(durumu(k)) && !DURAK.has(durumu(k)) && !gelen.has(no)) k.kontrol = true;
    }
    sonCanli = new Date().toISOString();
}

/* Detayı çekilecek maçlar */
function detaySec() {
    const t = simdi();
    const yedek = api.yedekte();
    const canliSaat = canliSaatte();
    const secim = [];

    for (const [no, k] of maclar) {
        const d = durumu(k);
        const lig = k.f.league.id;

        if (DURAK.has(d)) {
            if (t - (k.durakDeneme || 0) >= A.DURAK_ARALIK) { k.durakDeneme = t; secim.push(no); }
        }
        else if (k.kontrol || (BITTI.has(d) && !k.sonHal)) secim.push(no);
        else if (yedek) continue;
        else if (CANLI.has(d)) { if (canliSaat && detayli.get(lig)) secim.push(no); }
        else if (BITTI.has(d) && k.bitis && t - k.bitis < A.BITIS_SONRASI) { if (canliSaat && detayli.get(lig)) secim.push(no); }
        else if (BITTI.has(d) && !k.duzeltildi && t - k.bitis >= A.DUZELTME_SONRA) secim.push(no);
        else if (d === 'NS' && detayli.get(lig) && !k.kadro &&
                 k.f.fixture.timestamp - t <= A.KADRO_ONCESI && t - k.kadroDeneme >= A.KADRO_ARALIK) {
            k.kadroDeneme = t;
            secim.push(no);
        }
    }
    return secim;
}

async function detayCek(nolar) {
    for (let i = 0; i < nolar.length; i += 20) {
        const liste = await api.istek('/fixtures?ids=' + nolar.slice(i, i + 20).join('-') + SAAT);

        for (const f of liste) {
            const k = kaydet(f);
            const d = f.fixture.status.short;
            k.kontrol = false;

            if (BITTI.has(d)) {
                if (k.sonHal && simdi() - k.bitis >= A.DUZELTME_SONRA) k.duzeltildi = true;
                k.sonHal = true;
            }
            if (OYNANMAYACAK.has(d)) k.sonHal = true;
            if (f.lineups && f.lineups.length) k.kadro = true;
            sezon.macDegisti(f);

            /* Maç içeriği maçın gün odasına (sabah maçı iki günün listesindeyse ikisine); maç bitince olaylarla birlikte tam
               (istatistik vermeyen liglerde de), bitişten 2 saat sonraki son çekişte de. Gün dünden eski olunca içerikler
               odadan R2'ye taşınır (arsivle).
               Bir maçın verisindeki sorun turu durdurmaz: o maç atlanır, günlüğe yazılır. */
            const bitti = BITTI.has(d);
            k.detayF = f;
            if (bitti || (detayli.get(f.league.id) && (k.kadro || (f.statistics && f.statistics.length)))) {
                try {
                    const dokuman = icerik(k, f, bitti);
                    momentumAdim(k, f);
                    if (k.momentum) dokuman.momentum = k.momentum;
                    macGunleri(k).forEach(gun => oda.mac(gun, f.fixture.id, dokuman));
                    if (bitti) takimDosyasiYaz(k, dokuman);
                    if (bitti && !k.yariIstendi && k.istatistik && k.istatistik[0]) {
                        k.yariIstendi = true;
                        yariCek(k);
                    }
                } catch (e) {
                    console.error('Maç ' + f.fixture.id + ' yazılamadı: ' + e.message);
                }
            }
        }
    }
}

/*
 * ESPN (ESPN_LIGLER'deki liglerde): canlı saatlerde canlı, birazdan başlayacak (1 dk) ve yeni bitmiş (BITIS_SONRASI) maçlar.
 * Maçın ESPN verisi değişince gösterilen hal yeniden kurulur; ayrıntı geldiyse maç içeriği de (son API ayrıntısıyla) yazılır.
 */
async function espnCek() {
    if (!canliSaatte()) return;
    const t = simdi();
    const gerekenler = [...maclar].filter(([, k]) => {
        if (!espn.ligde(k)) return false;
        const d = durumu(k);
        const s = k.f.fixture.timestamp;
        return CANLI.has(d) || ((d === 'NS' || d === 'TBD') && s <= t + 60 && s >= t - 4 * 3600) ||
            (BITTI.has(d) && k.bitis && t - k.bitis < A.BITIS_SONRASI);
    });
    if (!gerekenler.length) return;
    await espn.tur(gerekenler, maclar, no => {
        const k = maclar.get(no);
        espnUygula(no, k);
        const bitti = BITTI.has(durumu(k));
        if (k.detayF && (bitti || detayli.get(k.f.league.id))) {
            const dokuman = icerik(k, k.detayF, bitti);
            macGunleri(k).forEach(gun => oda.mac(gun, no, dokuman));
            if (bitti) takimDosyasiYaz(k, dokuman);
        }
    });
}

/*
 * Opta istatistikleri (OPTA_LIGLER): canlı ve yeni biten maçlar, arkada (tur beklemez). Değerler değişince maç içeriği
 * (son API ayrıntısıyla) yeniden yazılır; bitmiş maçta takım dosyası da.
 */
function optaCek() {
    opta.tur(maclar, durumu, no => {
        const k = maclar.get(no);
        if (!k || !k.detayF) return;
        const bitti = BITTI.has(durumu(k));
        const dokuman = icerik(k, k.detayF, bitti);
        macGunleri(k).forEach(gun => oda.mac(gun, no, dokuman));
        if (bitti) takimDosyasiYaz(k, dokuman);
    });
}

/*
 * Gün dünden eski olunca: odadaki bütün maçların içeriği (oranlarla) R2'ye mac/{no}.json olarak yazılır, sonra oda boşaltılır.
 * Bir dosya yazılamazsa oda boşaltılmaz, sonraki turda yeniden denenir. Her gün sunucu açıldıktan sonra bir kez yapılır
 * (yeniden açılınca boş odada yeniden bakılır, iş yoktur).
 */
const arsivlenen = new Set();

async function arsivle(gun) {
    if (arsivlenen.has(gun)) return;
    try {
        const hepsi = await oda.macHepsi(gun);
        for (const [no, dokuman] of Object.entries(hepsi || {})) {
            await depo.yukle('mac/' + no + '.json', JSON.stringify({ ...dokuman, g: Date.now() }));
            sezon.icerikYazildi(Number(no));
        }
        oda.sil('gun/' + gun);
        arsivlenen.add(gun);
        if (Object.keys(hepsi || {}).length) console.log('Arşiv ' + gun + ': ' + Object.keys(hepsi).length + ' maç R2\'ye');
    } catch (e) {
        console.error('Arşiv ' + gun + ' yapılamadı: ' + e.message);
    }
}

/* Biten maçın iki takımının sezon dosyası (takim.js); skor ve ilk yarı skoru elle düzeltilmişse düzeltilmiş hali */
function takimDosyasiYaz(k, dokuman) {
    takim.macBitti({ ...k.detayF, goals: k.f.goals, score: k.f.score || k.detayF.score, fixture: { ...k.detayF.fixture, status: k.f.fixture.status } },
        dokuman, k.gun, B.saat(k.f.fixture.timestamp), B.hafta(k.f.league.round));
}

/* Maçın listesinde bulunduğu günler (kendi günü; sabah maçıysa ertesi gün de) */
const macGunleri = k => [k.gun, k.gun2].filter(Boolean);

/* ---------- Yazma ---------- */

/*
 * R2 takim.json: { s: sürüm (zaman, saniye), t: { takım no: ad } }, bütün takımlar (silinmez). Yeni ya da değişen ad
 * görülünce sürüm değişir; sürüm gün odasından (v.takim) telefona gider, telefon dosyayı yalnızca sürüm değişince indirir.
 */
let takimHali = null;

async function takimYaz() {
    if (!takimHali) {
        const eski = await depo.oku('takim.json') || {};
        takimHali = { s: eski.s || 0, t: eski.t || {} };
    }
    let degisti = !takimHali.s;
    const ekle = (no, ad) => {
        if (takimHali.t[no] === ad) return;
        takimHali.t[no] = ad;
        degisti = true;
    };
    for (const k of maclar.values())
        for (const takim of [k.f.teams.home, k.f.teams.away]) ekle(takim.id, B.ad(takim.name));
    /* Sezon listelerinde görülen takımlar (artık ligde olmayanlar dahil): yalnızca dosyada yoksa; eski sezondaki ad
       güncel adın üstüne yazılmaz (yazılsaydı ad her turda gidip gelir, sürüm her turda değişirdi) */
    for (const [no, ad] of sezon.takimlar) if (!(no in takimHali.t)) ekle(no, ad);
    if (degisti) {
        takimHali.s = simdi();
        depo.yaz('takim.json', JSON.stringify(takimHali));
    }
}

/*
 * R2 lig.json: { lig no: [kadro / istatistik veriyor mu 1 / 0, güncel sezon] }. Sezon takım dosyasının adındaki sezon;
 * millî maç organizasyonlarında 0 (takım dosyası maçın takvim yılına göre). Bilinmiyorsa yalnızca [1 / 0].
 */
function ligYaz() {
    depo.yaz('lig.json', JSON.stringify(Object.fromEntries(LIG_NO.map(no => {
        const sezon = takim.MILLI.has(no) ? 0 : ligSezon.get(no);
        return [no, sezon === undefined ? [detayli.get(no) ? 1 : 0] : [detayli.get(no) ? 1 : 0, sezon]];
    }))));
}

/*
 * Günün canlı skor satırları.
 * Gün odası gun/{gün}: r = satırlar (API'nin skoru), v = sürümler { takim, analiz }. Hızlı kaynağın skorunu (h) ve uyarısını (u)
 *   odaya program kendisi yazar; site skoru ikisinden birleştirir. Oda yalnızca değişenleri telefonlara iletir.
 * R2 gun/{gün}.json: aynı satırlar tek dosyada, değişince (bugün ve dünden eski günler, yarın ve sonrası buradan okunur).
 *   Canlı maçta hızlı kaynağın skoru varsa (kilitli değilse) dosyaya o yazılır; maç bitince ya da hızlı kayıt silinince API'ninki.
 */
/*
 * DEVRE BAŞLANGICI: dakika veritabanına yazılmaz; oynanan devrede devre kodu ve devrenin başladığı an
 * (planlanan başlama saatinden kaç saniye sonra) yazılır: "1H40", "2H3725", "ET6400". Site dakikayı hesaplar.
 * Devre değişince API'nin dakikasından hesaplanır; API'nin dakikası 2 dk'dan fazla saparsa bir kez düzeltilir.
 */
const DEVRE_TABAN = { '1H': 0, '2H': 45, 'ET': 90 };
const DEVRE_SON = { '1H': 45, '2H': 90, 'ET': 120 };

function devreMetni(k) {
    const s = k.f.fixture.status;
    const kod = s.short;
    if (!(kod in DEVRE_TABAN)) return null;

    const basla = k.f.fixture.timestamp;
    const taban = DEVRE_TABAN[kod];
    const dk = s.elapsed;
    const t = simdi();

    /* API'nin dakikası dk ise devre şu an (dk − taban − 1) dakika + yarım dakika önce başlamış sayılır */
    const hesapla = () => dk ? t - Math.max(0, (dk - taban - 1) * 60 + 30)
        : kod === '1H' ? basla : t;

    if (!k.devre || k.devre.kod !== kod) {
        k.devre = { kod, bas: hesapla() };
    } else if (dk && dk < DEVRE_SON[kod] && !s.extra) {
        const beklenen = Math.floor((t - k.devre.bas) / 60) + 1 + taban;
        if (Math.abs(beklenen - dk) > 2) k.devre.bas = hesapla();
    }
    return kod + (k.devre.bas - basla);
}

/* Maçın kırmızı kartları [ev, dep] (olaylardan: kırmızı ve ikinci sarıdan kırmızı) */
function kirmizilar(k) {
    const sayi = [0, 0];
    for (const e of k.olaylar || [])
        if (e[3] === 'k' && (e[4] === 'k' || e[4] === 'sk') && (e[2] === 0 || e[2] === 1)) sayi[e[2]]++;
    return sayi;
}

function gunYaz(gun) {
    const satirlar = {};
    const duz = {};
    const bilgi = {};

    for (const [no, k] of maclar) {
        if (k.gun !== gun && k.gun2 !== gun) continue;
        /* Kendi gününün listesinde, ertesi takvim gününde başlıyorsa saatin sonunda "+" */
        const ertesi = k.gun === gun && takvimGunu(k.f.fixture.timestamp) !== gun;
        const devre = devreMetni(k);
        const kirmizi = k.kirmizi || kirmizilar(k);
        const ist = canliIstatistik(k);
        const satir = B.satir(k.f, ertesi, devre, kirmizi, ist);
        satirlar[no] = satir;

        /*
         * Başlamamış maçın bilgisi: [stat, şehir, hakem, aralarındaki maçlar, eksik oyuncular [ev, dep]]
         * (hakemde API'nin eklediği ülke yazılmaz; sondaki boşlar yazılmaz)
         */
        if (durumu(k) === 'NS' || durumu(k) === 'TBD') {
            const yer = k.f.fixture.venue || {};
            const b = [yer.name || '', yer.city || '', (k.f.fixture.referee || '').split(',')[0].trim(),
                karsilasma.liste(k.f.teams.home.id, k.f.teams.away.id) || '',
                eksik.liste(no, k.f.teams.home.id, k.f.teams.away.id) || ''];
            while (b.length && (!b[b.length - 1] || !b[b.length - 1].length)) b.pop();
            if (b.length) bilgi[no] = b;
        } else {
            /* Başlamış maçta aralarındaki maçlar (bu maç hariç: İstatistik'te maç öncesi bölümü altta kalır) ve eksikler
               (bellekte varsa: Kadro'da yedeklerin altında) */
            const h2h = (karsilasma.liste(k.f.teams.home.id, k.f.teams.away.id) || []).filter(m => m[8] !== no);
            const b = ['', '', '', h2h.length ? h2h : '', eksik.liste(no, k.f.teams.home.id, k.f.teams.away.id) || ''];
            while (b.length && (!b[b.length - 1] || !b[b.length - 1].length)) b.pop();
            if (b.length) bilgi[no] = b;
        }

        /* R2 dosyasında canlı maçta hızlı kaynağın skoru, durumu ve kırmızı kartı (varsa) */
        const canli = CANLI.has(durumu(k)) && !elle.has(no);
        const hizli = canli && !bildirim.penaltilarda(no, durumu(k)) && /^(\d+)-(\d+)$/.exec(bildirim.hizliSkoru(no) || '');
        const hizliKirmizi = canli && /^(\d+)-(\d+)$/.exec(bildirim.hizliKirmizisi(no) || '');
        const hizliDevre = canli && hizliDevreMetni(k, bildirim.hizliDurumu(no), devre);
        duz[no] = hizli || hizliKirmizi || hizliDevre
            ? B.satir(hizli ? { ...k.f, goals: { home: Number(hizli[1]), away: Number(hizli[2]) } } : k.f, ertesi,
                hizliDevre || devre, hizliKirmizi ? [Number(hizliKirmizi[1]), Number(hizliKirmizi[2])] : kirmizi, ist)
            : satir;
    }

    /* Bu günden başka tarihe alınan maçlar: eski gününde ertelendi olarak */
    for (const [no, e] of ertelenen) {
        if ((e.gun !== gun && e.gun2 !== gun) || satirlar[no]) continue;
        satirlar[no] = duz[no] = B.satir(e.f, e.gun === gun && takvimGunu(e.f.fixture.timestamp) !== gun, null, null, null);
    }

    const surumler = {};
    if (takimHali && takimHali.s) surumler.takim = takimHali.s;
    if (analizSurum) surumler.analiz = analizSurum;
    Object.assign(surumler, logo.surumler());
    /* Gün odası yalnızca dün ve bugün; diğer günler yalnızca R2'den okunur */
    const [dun, bugun] = gunler();
    if (gun === dun || gun === bugun) oda.gun(gun, { r: satirlar, v: surumler });
    depo.yaz('gun/' + gun + '.json', JSON.stringify(duz));
    if (gun >= bugun) depo.yaz('bilgi/' + gun + '.json', JSON.stringify(bilgi), true);
}

/*
 * Hızlı kaynağın durumu (["2Y", değiştiği an ms]) satırın durum alanı olarak; API'nin durumuyla aynıysa null (API'ninki kalır).
 * Oynanan devrede "2H3725" (devrenin başladığı an: hızlı kaynakta değiştiği an), diğerlerinde API kodu (HT, FT…).
 */
function hizliDevreMetni(k, hizli, devre) {
    const kodlar = hizli && bildirim.HIZLI_API[hizli[0]];
    if (!kodlar || kodlar.includes(durumu(k))) return null;
    const kod = kodlar[0];
    return ['1H', '2H', 'ET'].includes(kod) ? kod + (Math.floor(hizli[1] / 1000) - k.f.fixture.timestamp) : kod;
}

/* Hızlı kaynağın skoru değişince (ya da kaydı silinince) maçın günleri hemen yeniden yazılır (R2 dosyası) */
function hizliDegisti(no) {
    const k = maclar.get(no);
    if (!k) return;
    for (const gun of [k.gun, k.gun2])
        if (gun && hazirGunler.includes(gun))
            gunYaz(gun);
}

/*
 * HIZLI KAYNAK: dün ve bugünün gün odası dinlenir (sunucu telefon gibi bağlanır). Bağlanınca gelen hal ("l") yalnızca
 * not edilir; sonraki değişiklikler ("d") bildirim gönderebilir (bildirim.js), R2 gün dosyası yeniden yazılır.
 */
const dinlenenGunler = new Map();   /* gün → bağlantıyı kapatma */
const hizliGunleri = new Map();     /* maç no → hızlı kaydının bulunduğu gün odası */

function hizliDinle(gunler) {
    for (const [gun, kapat] of dinlenenGunler) {
        if (gunler.includes(gun)) continue;
        kapat();
        dinlenenGunler.delete(gun);
    }
    for (const gun of gunler)
        if (!dinlenenGunler.has(gun)) dinlenenGunler.set(gun, oda.dinle(gun, mesaj => hizliMesaj(gun, mesaj)));
}

function hizliMesaj(gun, mesaj) {
    /* h skor, hd durum, hk kırmızı kart, hc korner; "l" gelince bu günün maçlarında kaydı olmayanlar silinmiş sayılır */
    const al = tur => {
        if (mesaj.t === 'd') return mesaj[tur];
        if (mesaj.t !== 'l') return null;
        const hepsi = {};
        Object.keys(mesaj.r || {}).forEach(no => { hepsi[no] = null; });
        return Object.assign(hepsi, mesaj[tur] || {});
    };
    const gonder = mesaj.t === 'd' && canliSaatte();
    const degisen = new Set();
    const isle = (tur, alici) => {
        const degerler = al(tur);
        if (!degerler) return;
        for (const [no, deger] of Object.entries(degerler))
            if (deger !== null) hizliGunleri.set(Number(no), gun);
        alici(degerler, gonder).forEach(no => degisen.add(no));
    };
    isle('h', bildirim.hizliAl);
    isle('hd', bildirim.hizliDurumAl);
    isle('hk', bildirim.hizliKirmiziAl);
    /* Korner yalnızca bildirim için (sitede gösterilmez, hızlı kaydın gününü etkilemez) */
    bildirim.hizliKornerAl(al('hc'), gonder);
    /* Hızlı kaydı kalmayan maç bu günden çıkar */
    degisen.forEach(no => {
        if (hizliGunleri.get(no) === gun && bildirim.hizliSkoru(no) === undefined &&
            bildirim.hizliDurumu(no) === undefined && bildirim.hizliKirmizisi(no) === undefined)
            hizliGunleri.delete(no);
    });
    degisen.forEach(hizliDegisti);
}

/* Maçın hızlı kaydını gün odasından siler (alanlar: "h", "u", "d", "k"; verilmezse hepsi) */
function hizliSilMac(no, alanlar) {
    const k = maclar.get(no);
    const gunler = new Set([hizliGunleri.get(no), k && k.gun, k && k.gun2].filter(Boolean));
    gunler.forEach(gun => oda.hizliSil(gun, [no], alanlar));
}

/*
 * ÖZET (oynanan ve biten maçların olayları), dün ve bugün için:
 *   Gün odası gun/{gün}: o = yalnızca olayları değişen maçlar. Oda saklamaz, telefonlara iletir ve günlüğüne yazar.
 *   R2 ozet/{gün}.json: { k, s, m: { maç no: [olaylar] } } (arşiv), gzip ile sıkıştırılmış. OZET_R2_ARALIK'ta bir, değiştiyse
 *     yazılır: odanın aldığı hal ve o andaki oda kimliği (k) ve sırası (s). Telefon dosyayı okuyunca s'den sonrakileri odadan ister.
 * Sunucu yeni açıldıysa olayları henüz çekilmemiş maçların eski kaydı R2'deki dosyadan korunur.
 */
const ozetHali = new Map();   /* gün → { maç no: olaylar } (son yazılan) */

async function ozetYaz(gun) {
    if (!ozetHali.has(gun)) {
        const eski = await depo.oku('ozet/' + gun + '.json');
        ozetHali.set(gun, eski && eski.m || {});
    }

    const ozet = {};
    for (const [no, olay] of Object.entries(ozetHali.get(gun))) {
        const k = maclar.get(Number(no));
        if (k && k.gun === gun && k.olaylar === null) ozet[no] = olay;
    }
    for (const [no, k] of maclar) {
        if (k.gun !== gun || !k.olaylar) continue;
        const d = durumu(k);
        if (CANLI.has(d) || BITTI.has(d)) ozet[no] = k.olaylar.map(B.kisaOlay);
    }
    ozetHali.set(gun, ozet);
    oda.ozet(gun, ozet);
}

/* R2 Özet dosyaları: odanın aldığı hal değiştiyse (zamanlayıcıyla, OZET_R2_ARALIK'ta bir) */
const ozetR2Surum = new Map();   /* gün → son yazılan sürüm */

function ozetR2Yaz() {
    for (const gun of ozetHali.keys()) {
        const hal = oda.ozetHali(gun);
        if (!hal || ozetR2Surum.get(gun) === hal.surum) continue;
        ozetR2Surum.set(gun, hal.surum);
        depo.yaz('ozet/' + gun + '.json', hal.metin, true);
    }
}

async function durumYaz() {
    await db.yaz('sistem/durum', {
        calisiyor: true,
        son_tur: new Date().toISOString(),
        son_canli_istek: sonCanli,
        canli_mac: [...maclar.values()].filter(k => CANLI.has(durumu(k))).length,
        takip_edilen_mac: maclar.size,
        kalan_istek: api.durum.kalan,
        gunluk_hak: api.durum.hak,
        acilistan_beri_istek: api.durum.istek,
        acilistan_beri_yazma: db.yazmaSayisi(),
        son_hata: sonHata,
        r2_son_hata: depo.sonHata(),
        oda_son_hata: oda.sonHata()
    });
}

/* Dünden eski maçları hafızadan sil (veritabanında kalırlar) */
function temizle(dun) {
    for (const [no, k] of maclar) if (k.gun < dun && !(k.gun2 && k.gun2 >= dun)) maclar.delete(no);
    depo.unutEski(dun);
    for (const gun of ozetHali.keys()) if (gun < dun) ozetHali.delete(gun);
    for (const gun of ozetR2Surum.keys()) if (gun < dun) ozetR2Surum.delete(gun);
    espn.unut(no => maclar.has(no));
    opta.unut(no => maclar.has(no));
    oda.unut(yol => {
        const [tur, ad] = yol.split('/');
        return tur === 'gun' ? ad >= dun : maclar.has(Number(ad));
    });
}

/* ---------- Tur ---------- */

async function tur() {
    const basla = Date.now();
    const tumu = gunler();
    const [dun, bugun, yarin] = tumu;

    try {
        hizliDinle([dun, bugun]);

        if (basla - zaman.kapsam >= A.KAPSAM_ARALIK) {
            await kapsamCek();
            ligYaz();
            zaman.kapsam = basla;
        }

        /* Dünden eski günler: maç içerikleri odadan R2'ye taşınır, oda boşaltılır (o günler R2'den okunur) */
        for (let i = 2; i <= A.ODA_GUN_SAKLA; i++) await arsivle(gunAdi(basla - A.BUGUN_KAYMA * SAAT_MS - i * 864e5));

        /* Bir gün iki takvim gününe yayılır (07:00 → ertesi gün 06:59): bir takvim günü fazla çekilir */
        const takvim = [...tumu, sonrakiGun(tumu[tumu.length - 1])];
        for (const gun of takvim) {
            const aralik = gun === bugun ? A.FIKSTUR_BUGUN : gun === yarin ? A.FIKSTUR_YARIN : gun === dun ? A.FIKSTUR_DIGER : A.FIKSTUR_ILERI;
            if (basla - (zaman.fikstur[gun] || 0) < aralik) continue;
            if (gun !== bugun && gun !== yarin && api.yedekte()) continue;
            await fiksturCek(gun);
            zaman.fikstur[gun] = basla;
        }

        for (const gun of [dun, bugun]) if (zaman.fikstur[gun] && !momentumOkunan.has(gun)) await momentumYukle(gun);

        if (canliGerekli()) {
            await canliCek();
            bildirim.hizliKontrol(hizliSilMac);
            const kontrol = [...maclar].filter(([, k]) => k.kontrol).map(([no]) => no);
            if (kontrol.length) await detayCek(kontrol);
        }

        await espnCek();
        optaCek();

        if (yenilenecek.size) await yenile();

        if (basla - zaman.detay >= A.DETAY_ARALIK) {
            zaman.detay = basla;
            await detayCek(detaySec());
        }

        /* Fikstürü bu açılışta çekilmemiş gün yazılmaz (yarım liste eski satırları silmesin) */
        const hazir = tumu.filter(gun => zaman.fikstur[gun] && zaman.fikstur[sonrakiGun(gun)]);
        hazirGunler = hazir;
        await takimYaz();
        /* Yorum yazılabilen maçlar: mesaj odasına bir kez bildirilir */
        for (const no of maclar.keys()) oda.acik(no);
        for (const gun of hazir) gunYaz(gun);
        for (const gun of hazir) if (gun <= bugun) await ozetYaz(gun);

        /* Gün değişince bugünün oranları (R2'den) gün odasına */
        await oran.odayaYukle(bugun);

        /* Oranlar (günde 2 kez): bugün ve sonraki 7 günün fikstürü hazırsa. Beklenmez, arka planda sürer */
        const ileri = tumu.slice(1);
        if (ileri.every(gun => hazir.includes(gun)))
            oran.kontrol(maclar, ileri, bugun);

        await sezon.adim(lig => ligSezon.has(lig) ? { yil: ligSezon.get(lig), sezon: ligSezonAdi.get(lig) } : null);
        takim.doldur(sezon.devamEdenler());
        opta.gecmis(sezon.devamEdenler(), no => (takimHali && takimHali.t[no]) || sezon.takimlar.get(no), dun);
        if (takimHali) logo.adim(Object.keys(takimHali.t));
        await puan.adim(new Map([...maclar.values()].map(k => [k.f.league.id, { sezon: k.f.league.season, kupa: kupa.has(k.f.league.id) }])));

        /* Aralarındaki maçlar: fikstürdeki başlamamış maçlar (gün sırasıyla; önce yakın günler) */
        [...maclar.values()].filter(k => k.gun >= bugun && (durumu(k) === 'NS' || durumu(k) === 'TBD'))
            .sort((a, b) => a.f.fixture.timestamp - b.f.fixture.timestamp)
            .forEach(k => karsilasma.goruldu(k.f.teams.home.id, k.f.teams.away.id));
        await karsilasma.adim();

        /* Eksik oyuncular: bugün ve sonraki günlerin başlamamış maçları, kadro veren ligler */
        await eksik.adim({
            maclar, bugun,
            secili: k => k.gun >= bugun && (durumu(k) === 'NS' || durumu(k) === 'TBD') && detayli.get(k.f.league.id)
        });

        temizle(dun);
        sonHata = null;
    } catch (e) {
        sonHata = e.message;
        console.error('Hata: ' + e.message);
    }

    try {
        if (Date.now() - zaman.durum >= 60000) {
            zaman.durum = Date.now();
            await durumYaz();
        }
    } catch (e) {
        console.error('Durum yazılamadı: ' + e.message);
    }

    setTimeout(tur, Math.max(1000, turAraligi() - (Date.now() - basla)));
}

if (require.main === module) {
    console.log('Sunucu başladı: ' + A.LIGLER.map(l => l.ad).join(', '));
    zil.yukle();
    zil.calis();
    oda.bildirimDinle(is => bildirim.tokenlaraGonder(is.tokenlar, is.baslik, is.metin, A.SITE_ADRES + is.link), zil);
    bildirim.eskiZilSil();
    yonetimDinle();
    setInterval(ozetR2Yaz, A.OZET_R2_ARALIK);
    tur();
}

module.exports = { tur, maclar };
