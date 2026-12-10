/*
 * BİLDİRİMLER (Firebase Cloud Messaging)
 * - Bildirim odasından gelen işlerle cihazı zili açık maçların konusuna (mac-{no}) abone eder / çıkarır.
 * - Maçta gol, VAR iptali, kırmızı kart, kaçan penaltı (yalnızca API), başlama, devre ve maç sonunda konuya tek mesaj gönderir.
 * - Gol ve gol iptali hızlı kaynaktan (gün odasındaki h) da gelir: hangi kaynak önce görürse o gönderir,
 *   diğeri aynı skor için tekrar göndermez (bildirilen skor ortak tutulur).
 * - Kırmızı kart (hk), devre arası ve maç sonu (hd) da öyle: önce gören gönderir, bildirilenler ortak tutulur.
 * - Korner (hc) yalnızca hızlı kaynaktan; ayrı konuya (mac-k{no}): sitede zile basılı tutunca açılan menüde Korner seçilen maçlar.
 * Her olay yalnızca bir kez gönderilir; ilk görülen maç yalnızca not edilir.
 */

require('./veritabani');   /* Firebase bağlantısı orada kurulur */
const { getFirestore } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');
const A = require('./ayarlar');
const B = require('./bicim');

const BASLAMADI = new Set(['NS', 'TBD']);
const BITTI = new Set(['FT', 'AET', 'PEN']);

const konu = no => 'mac-' + no;

/* ---------- Maç olayları ---------- */

const durumlar = new Map();   /* maç no → { skor, durum, kirmizi, takim, dakika } (API'den) */
const bildirilen = new Map(); /* maç no → bildirimi gönderilmiş skor [ev, dep] (API ve hızlı kaynak ortak) */
const bildirilenKirmizi = new Map(); /* maç no → bildirimi gönderilmiş kırmızı kart sayısı [ev, dep] (ortak) */
const bildirilenDurum = new Map();   /* maç no → bildirimi gönderilmiş durumlar Set("devre", "son") (ortak) */
const CANLI = new Set(['1H', 'HT', '2H', 'ET', 'BT', 'P', 'SUSP', 'INT', 'LIVE']);

/* Taraf başına kırmızı kart sayısı (ikinci sarıdan kırmızı dahil) */
function kirmizilar(olaylar) {
    const sayi = [0, 0];
    olaylar.forEach(e => {
        if (e[3] === 'k' && (e[4] === 'k' || e[4] === 'sk') && (e[2] === 0 || e[2] === 1)) sayi[e[2]]++;
    });
    return sayi;
}

/* Tarafın golleri / kırmızı kartları (kaçan penaltı gol değildir) */
function oyuncular(olaylar, taraf, tur) {
    return (olaylar || [])
        .filter(e => e[2] === taraf && e[3] === tur && (tur === 'g' ? e[4] !== 'kp' : e[4] === 'k' || e[4] === 'sk'))
        .map(e => e[5] || '');
}

/*
 * API'den gelen maçı bir önceki haliyle karşılaştırır.
 * gonder: false ise (canlı saatler dışı) yalnızca not edilir.
 */
function kontrol(f, olaylar, gonder) {

    const no = f.fixture.id;
    const durum = f.fixture.status.short;
    const skor = [f.goals.home || 0, f.goals.away || 0];
    const once = durumlar.get(no);
    const kirmizi = olaylar ? kirmizilar(olaylar) : (once ? once.kirmizi : [0, 0]);
    /* Kaçan penaltılar (maç içinde; penaltı atışları sayılmaz): [[dakika, oyuncu], ...] taraf başına */
    const kacan = olaylar ? [0, 1].map(t => olaylar.filter(e => e[2] === t && e[3] === 'g' && e[4] === 'kp')
        .map(e => [e[0] + (e[1] ? '+' + e[1] : '') + "' ", e[5] || ''])) : once ? once.kacan : null;

    const ev = B.ad(f.teams.home.name);
    const dep = B.ad(f.teams.away.name);
    const takim = [ev, dep];
    const dakika = f.fixture.status.elapsed ? f.fixture.status.elapsed + (f.fixture.status.extra ? '+' + f.fixture.status.extra : '') + "' " : '';
    const sonuc = ev + ' ' + skor[0] + ' - ' + skor[1] + ' ' + dep;

    durumlar.set(no, { skor, durum, kirmizi, takim, dakika, kacan });

    /* Bildirilen skor ve kırmızı kart: API'de değişen taraf ilerler (hızlı kaynak öndeyse geri gitmez); iptalde iner */
    const ilerlet = (harita, deger, onceki) => {
        const duyurulan = harita.get(no);
        const yeni = duyurulan ? duyurulan.slice() : deger.slice();
        if (onceki) [0, 1].forEach(t => {
            if (deger[t] > onceki[t]) yeni[t] = Math.max(yeni[t], deger[t]);
            if (deger[t] < onceki[t]) yeni[t] = deger[t];
        });
        harita.set(no, yeni);
        return duyurulan;
    };
    /* Hızlı kaynağın 3 dk içinde iptal ettiği golü API geç getirdiyse: bildirilmez, bildirilen skor da ilerlemez */
    const hayalet = [0, 1].map(t => !!once && skor[t] > once.skor[t] && tekrarMi(no, t, skor[t], 'api'));
    const duyurulan = ilerlet(bildirilen, skor.map((n, t) => hayalet[t] ? once.skor[t] : n), once && once.skor);
    const duyurulanKirmizi = ilerlet(bildirilenKirmizi, kirmizi, once && once.kirmizi);
    const durumBildirildi = ad => (bildirilenDurum.get(no) || new Set()).has(ad);

    if (!once || !gonder) return;

    /* Hızlı kaynak başlamayı zaten bildirdiyse tekrar gönderilmez */
    if (BASLAMADI.has(once.durum) && durum === '1H' && !durumBildirildi('basla')) {
        bildirilenDurum.set(no, (bildirilenDurum.get(no) || new Set()).add('basla'));
        gonderMesaj(no, 'Maç başladı', ev + ' - ' + dep);
    }

    [0, 1].forEach(t => {
        const goller = oyuncular(olaylar, t, 'g');
        /* Hızlı kaynak bu golü zaten bildirdiyse tekrar gönderilmez */
        /* API'nin iptali (bildirilmiş bir golünse) kaydedilir */
        if (skor[t] < once.skor[t] && (!duyurulan || duyurulan[t] >= once.skor[t]))
            iptalEt(no, t, once.skor[t], 'api');
        for (let i = Math.max(once.skor[t], duyurulan ? duyurulan[t] : 0); i < skor[t] && !hayalet[t]; i++) {
            const oyuncu = goller[i] !== undefined ? goller[i] : goller[goller.length - 1] || '';
            gonderMesaj(no, '⚽ GOL! ' + takim[t], dakika + sonuc + (oyuncu ? ' · ' + oyuncu : ''));
        }
        if (skor[t] < once.skor[t] && (!duyurulan || skor[t] < duyurulan[t]))
            gonderMesaj(no, 'VAR: ' + takim[t] + ' golü iptal', sonuc);
        /* Hızlı kaynak bu kırmızı kartı zaten bildirdiyse tekrar gönderilmez */
        if (kirmizi[t] > Math.max(once.kirmizi[t], duyurulanKirmizi ? duyurulanKirmizi[t] : 0)) {
            const oyuncu = oyuncular(olaylar, t, 'k').pop() || '';
            gonderMesaj(no, '🟥 Kırmızı kart: ' + takim[t], dakika + (oyuncu ? oyuncu + ' · ' : '') + sonuc);
        }
        /* Kaçan penaltı (yalnızca API'den; penaltı atışlarında gönderilmez; olaylar ilk kez gelince yalnızca kaydedilir) */
        if (!['P', 'PEN'].includes(durum) && kacan && once.kacan)
            kacan[t].slice(once.kacan[t].length).forEach(([dk, oyuncu]) =>
                gonderMesaj(no, '❌ Penaltı kaçtı: ' + takim[t], dk + (oyuncu ? oyuncu + ' · ' : '') + sonuc));
    });

    const durumGonder = (ad, baslik) => {
        if (durumBildirildi(ad)) return;
        bildirilenDurum.set(no, (bildirilenDurum.get(no) || new Set()).add(ad));
        gonderMesaj(no, baslik, sonuc);
    };

    if (once.durum !== 'HT' && durum === 'HT')
        durumGonder('devre', 'Devre arası');

    if (!BITTI.has(once.durum) && BITTI.has(durum))
        durumGonder('son', 'Maç sonu');
}

/*
 * İptal edilen goller (maç no → [{ t: taraf, deger: iptal edilen gol sayısı, kaynak: 'api' | 'hizli', zaman }]): bir kaynağın
 * iptal ettiği golü diğer kaynak 3 dk içinde getirirse (ör. API geç işledi) bildirilmez; bildirilen skor ilerlemediği için
 * ardından gelen iptali de bildirilmez (ve iptal sayılmaz: aynı kaynağın gerçek yeni golü bastırılmaz).
 */
const IPTAL_SURE = 3 * 60000;
const iptaller = new Map();

function iptalEt(no, t, deger, kaynak) {
    const liste = (iptaller.get(no) || []).filter(x => Date.now() - x.zaman < IPTAL_SURE);
    liste.push({ t, deger, kaynak, zaman: Date.now() });
    iptaller.set(no, liste);
}

/* Diğer kaynağın 3 dk içinde iptal ettiği gol mü */
function tekrarMi(no, t, deger, kaynak) {
    return (iptaller.get(no) || []).some(x => x.t === t && x.deger === deger && x.kaynak !== kaynak && Date.now() - x.zaman < IPTAL_SURE);
}

/* ---------- Hızlı kaynak (gün odasından, index.js iletir) ---------- */

/*
 * Hızlı kaynakta skor değişince: API'nin bildirdiğinden ilerideyse gol, gerideyse iptal bildirimi.
 * Yalnızca API'de canlı görünen maçlarda ve canlı saatlerde.
 */
function hizliSkor(no, deger, gonder) {

    const d = durumlar.get(no);
    const m = /^(\d+)-(\d+)$/.exec(deger || '');
    if (!d || !m || !CANLI.has(d.durum) || penaltilarda(no, d.durum)) return;

    const skor = [Number(m[1]), Number(m[2])];
    const duyurulan = bildirilen.get(no) || d.skor;
    /* API'nin 3 dk içinde iptal ettiği golü hızlı kaynak getirdiyse: bildirilmez, bildirilen skor da ilerlemez */
    const hayalet = [0, 1].map(t => skor[t] > duyurulan[t] && tekrarMi(no, t, skor[t], 'hizli'));
    bildirilen.set(no, skor.map((n, t) => hayalet[t] ? duyurulan[t] : n));
    [0, 1].forEach(t => {
        if (skor[t] < duyurulan[t]) iptalEt(no, t, duyurulan[t], 'hizli');
    });

    if (!gonder) return;

    const sonuc = d.takim[0] + ' ' + skor[0] + ' - ' + skor[1] + ' ' + d.takim[1];
    [0, 1].forEach(t => {
        if (hayalet[t]) return;
        for (let i = duyurulan[t]; i < skor[t]; i++)
            gonderMesaj(no, '⚽ GOL! ' + d.takim[t], d.dakika + sonuc);
        if (skor[t] < duyurulan[t])
            gonderMesaj(no, 'VAR: ' + d.takim[t] + ' golü iptal', sonuc);
    });
}

/*
 * Hızlı kaynağın kırmızı kartı ("0-1") API'nin bildirdiğinden ilerideyse kırmızı kart bildirimi.
 * Hızlı kaynağın durumu 1Y / IY / 2Y / MS olunca maç başladı / devre arası / ikinci yarı başladı / maç sonu bildirimi.
 * Maç başladı API'de başlamamış görünen maçta da gider; diğerleri yalnızca API'de canlı görünen maçlarda.
 */
function hizliKirmizi(no, deger, gonder) {

    const d = durumlar.get(no);
    const m = /^(\d+)-(\d+)$/.exec(deger || '');
    if (!d || !m || !CANLI.has(d.durum)) return;

    const kirmizi = [Number(m[1]), Number(m[2])];
    const duyurulan = bildirilenKirmizi.get(no) || d.kirmizi;
    bildirilenKirmizi.set(no, kirmizi.slice());

    if (!gonder) return;

    const skor = bildirilen.get(no) || d.skor;
    const sonuc = d.takim[0] + ' ' + skor[0] + ' - ' + skor[1] + ' ' + d.takim[1];
    [0, 1].forEach(t => {
        if (kirmizi[t] > duyurulan[t])
            gonderMesaj(no, '🟥 Kırmızı kart: ' + d.takim[t], d.dakika + sonuc);
    });
}

function hizliDurum(no, deger, gonder) {

    const d = durumlar.get(no);
    const ad = { '1Y': 'basla', IY: 'devre', '2Y': 'ikinci', MS: 'son' }[deger];
    if (!d || !ad || (ad === 'basla' ? !BASLAMADI.has(d.durum) : !CANLI.has(d.durum))) return;

    const bildirilenler = bildirilenDurum.get(no) || new Set();
    bildirilenDurum.set(no, bildirilenler);
    if (bildirilenler.has(ad) || (ad === 'devre' && d.durum === 'HT')) return;
    bildirilenler.add(ad);

    if (!gonder) return;

    if (ad === 'basla')
        return gonderMesaj(no, 'Maç başladı', d.takim[0] + ' - ' + d.takim[1]);
    const skor = bildirilen.get(no) || d.skor;
    gonderMesaj(no, { devre: 'Devre arası', ikinci: 'İkinci yarı başladı', son: 'Maç sonu' }[ad],
        d.takim[0] + ' ' + skor[0] + ' - ' + skor[1] + ' ' + d.takim[1]);
}

/* Hızlı kaynağın durumunun API'deki karşılığı (ilki yazılan kod): sunucunun gün dosyası ve karşılaştırma için */
const HIZLI_API = {
    '1Y': ['1H'], IY: ['HT'], '2Y': ['2H'], UZB: ['BT'], UZ1: ['ET'], UZIY: ['BT'], UZ2: ['ET'],
    PENB: ['P', 'BT'], PEN: ['P'], MS: ['FT', 'AET', 'PEN'], DUR: ['SUSP', 'INT'], YARIDA: ['ABD'], ERT: ['PST'], IPTAL: ['CANC']
};

const hizliKayit = new Map();  /* maç no → hızlı kaynağın skoru "2-1" */
const hizliFark = new Map();   /* maç no → API skorundan farklı olduğu ilk an (ms) */
const hizliDurumKayit = new Map();    /* maç no → hızlı kaynağın durumu ["2Y", değiştiği an ms] */
const hizliKirmiziKayit = new Map();  /* maç no → hızlı kaynağın kırmızı kartı "0-1" */
const durumFark = new Map();          /* maç no → durumu API'dekinden farklı olduğu ilk an (ms) */
const kirmiziFark = new Map();        /* maç no → kırmızı kartı API'dekinden farklı olduğu ilk an (ms) */

/*
 * Gün odasından gelen hızlı skorlar: { maç no: "2-1" }, null = silindi (uyarılar sunucuyu ilgilendirmez).
 * gonder: yeni skor bildirim gönderebilir mi (odaya bağlanınca gelen ilk hal göndermez; canlı saatlerde değilse de göndermez).
 * Değişen maçların numaraları döner.
 */
function hizliAl(skorlar, gonder) {
    const degisen = new Set();
    for (const [anahtar, deger] of Object.entries(skorlar || {})) {
        const no = Number(anahtar);
        if ((hizliKayit.get(no) ?? null) === deger) continue;
        if (deger === null) {
            hizliKayit.delete(no);
            hizliFark.delete(no);
        } else {
            hizliKayit.set(no, deger);
            hizliSkor(no, deger, gonder);
        }
        degisen.add(no);
    }
    return degisen;
}

/* Gün odasından gelen hızlı durumlar ({ maç no: ["2Y", an] }) ve kırmızı kartlar ({ maç no: "0-1" }); hizliAl gibi */
function hizliDurumAl(degerler, gonder) {
    return hizliKaydet(hizliDurumKayit, durumFark, degerler, (no, deger) => hizliDurum(no, deger[0], gonder),
        (a, b) => a && b && a[0] === b[0] && a[1] === b[1]);
}

function hizliKirmiziAl(degerler, gonder) {
    return hizliKaydet(hizliKirmiziKayit, kirmiziFark, degerler, (no, deger) => hizliKirmizi(no, deger, gonder), (a, b) => a === b);
}

/*
 * Gün odasından gelen hızlı kornerler ({ maç no: "3-2" }): bir takımınki artınca korner bildirimi (yalnızca korneri açan
 * zillere: konu mac-k{no}). İlk gelen değer (program yeni açıldı, sunucu yeni bağlandı) yalnızca kaydedilir.
 * Yalnızca API'de canlı görünen maçlarda. Sitede korner gösterilmediği için değişen maç döndürmez.
 */
function hizliKornerAl(degerler, gonder) {
    for (const [anahtar, deger] of Object.entries(degerler || {})) {
        const no = Number(anahtar);
        const once = hizliKornerKayit.get(no);
        const m = /^(\d+)-(\d+)$/.exec(deger || '');
        if (!m) {
            hizliKornerKayit.delete(no);
            continue;
        }
        const korner = [Number(m[1]), Number(m[2])];
        hizliKornerKayit.set(no, korner);
        const d = durumlar.get(no);
        if (!once || !gonder || !d || !CANLI.has(d.durum)) continue;
        const skor = bildirilen.get(no) || d.skor;
        const sonuc = d.takim[0] + ' ' + skor[0] + ' - ' + skor[1] + ' ' + d.takim[1];
        [0, 1].forEach(t => {
            if (korner[t] > once[t])
                gonderMesaj(no, '🚩 Korner: ' + d.takim[t], d.dakika + 'Korner ' + korner[0] + '-' + korner[1] + ' · ' + sonuc, 'k' + no);
        });
    }
    return new Set();
}
const hizliKornerKayit = new Map();   /* maç no → hızlı kaynağın korneri [ev, dep] */

function hizliKaydet(kayit, fark, degerler, yeniGeldi, ayni) {
    const degisen = new Set();
    for (const [anahtar, deger] of Object.entries(degerler || {})) {
        const no = Number(anahtar);
        const once = kayit.get(no) ?? null;
        if (once === deger || (once !== null && deger !== null && ayni(once, deger))) continue;
        if (deger === null) {
            kayit.delete(no);
            fark.delete(no);
        } else {
            kayit.set(no, deger);
            yeniGeldi(no, deger);
        }
        degisen.add(no);
    }
    return degisen;
}

/*
 * Hızlı kaynağın skoru, canlı maçta API'nin skorundan HIZLI_FARK süresince farklı kalırsa
 * (program durmuş, yanlış ya da iptal edilmiş gol) maçın hızlı kaydı ve uyarısı silinir; site API skoruna döner.
 * Durum ve kırmızı kart da öyle: API'dekinden HIZLI_FARK süresince farklı kalırsa yalnızca o alan silinir.
 * Yalnızca API'nin canlı skoru yeni çekilmişken çağrılır (index.js), API'ye ulaşılamıyorsa karşılaştırılmaz.
 * sil(maç no, alanlar): kaydı gün odasından siler (index.js verir; alanlar "h", "u", "d", "k").
 */
function hizliKontrol(sil) {
    const t = Date.now();
    /* kayit: hızlı değerler, fark: farklı olduğu ilk an, apiyle(değer, API hali): aynı mı, turler: silinecek alanlar */
    const denetle = (kayit, fark, apiyle, turler) => {
        for (const [no, deger] of kayit) {
            const d = durumlar.get(no);
            if (!d || !CANLI.has(d.durum) || apiyle(deger, d)) {
                fark.delete(no);
                continue;
            }
            if (!fark.has(no)) fark.set(no, t);
            else if (t - fark.get(no) >= A.HIZLI_FARK) {
                fark.delete(no);
                console.log('Hızlı kayıt silindi (' + no + ', ' + turler.join(', ') + '): ' + JSON.stringify(deger) + ', API ' + d.durum + ' ' + d.skor.join('-') + ' kırmızı ' + d.kirmizi.join('-'));
                sil(no, turler);
            }
        }
    };
    denetle(hizliKayit, hizliFark, (deger, d) => deger === d.skor.join('-'), ['h', 'u']);
    denetle(hizliDurumKayit, durumFark, (deger, d) => d.durum === 'LIVE' || (HIZLI_API[deger[0]] || []).includes(d.durum), ['d']);
    denetle(hizliKirmiziKayit, kirmiziFark, (deger, d) => deger === d.kirmizi.join('-'), ['k']);
}

/* Hızlı kaynağın maç için son skoru ("2-1"), yoksa undefined */
const hizliSkoru = no => hizliKayit.get(no);

/* Penaltı atışları (API'de P ya da hızlı kaynakta PENB / PEN): hızlı kaynağın skoru atışları da sayıyor, kullanılmaz */
function penaltilarda(no, apiDurum) {
    const hizli = hizliDurumKayit.get(no);
    return apiDurum === 'P' || !!hizli && (hizli[0] === 'PEN' || hizli[0] === 'PENB');
}
/* Hızlı kaynağın durumu ["2Y", an] / kırmızı kartı "0-1", yoksa undefined */
const hizliDurumu = no => hizliDurumKayit.get(no);
const hizliKirmizisi = no => hizliKirmiziKayit.get(no);

/* konuNo: bildirimin konusu (verilmezse maç no; korner bildiriminde "k" + maç no) */
function gonderMesaj(no, baslik, metin, konuNo = no) {
    let mesajci;
    try {
        mesajci = getMessaging();
    } catch (e) {
        console.error('Bildirim gönderilemedi: ' + e.message);
        return;
    }
    mesajci.send({
        topic: konu(konuNo),
        webpush: {
            notification: {
                title: baslik,
                body: metin,
                icon: A.SITE_ADRES + 'cs-icon-192.png'
            },
            fcmOptions: { link: A.SITE_ADRES + '#mac=' + no }
        }
    }).catch(e => console.error('Bildirim gönderilemedi (' + no + '): ' + e.message));
}

/* ---------- Zil kayıtları ----------
 * Kayıtlar bildirim odasında (oda/src/index.js → BildirimOdasi): site zil değişince oraya gönderir. Oda her değişiklik için
 * "bu cihaz anahtarını şu maçlara abone et / şunlardan çıkar" işini hesaplar, sunucuya iletir (oda.bildirimDinle).
 * Yanıt bildirimlerinde kişinin cihaz anahtarlarını da oda bulur. Sunucu kayıtları tutmaz.
 */

/* Cihaz anahtarını maçların konusuna abone eder / çıkarır (maç başına tek istek). Anahtar geçersizse [anahtar] döner */
async function abone(token, ekle, cikar) {
    for (const [islem, liste] of [['cikar', cikar || []], ['ekle', ekle || []]]) {
        for (const mac of liste) {
            const sonuc = islem === 'ekle'
                ? await getMessaging().subscribeToTopic([token], konu(mac))
                : await getMessaging().unsubscribeFromTopic([token], konu(mac));
            const kod = ((sonuc.errors[0] || {}).error || {}).code || '';
            if (/registration-token-not-registered|invalid-registration-token|invalid-argument/.test(kod))
                return [token];
            if (sonuc.failureCount) console.warn('Abonelik başarısız (' + konu(mac) + '): ' + kod);
        }
    }
    return [];
}

/*
 * Yanıt bildirimi (mesajda @rumuz): kişinin cihaz anahtarlarına (oda bulur). Geçersizleşmiş anahtarlar döner
 * (oda o kayıtları siler).
 */
async function tokenlaraGonder(tokenlar, baslik, metin, link) {
    const gecersiz = [];
    for (const token of tokenlar || []) {
        try {
            await getMessaging().send({
                token: token,
                webpush: {
                    notification: { title: baslik, body: metin, icon: A.SITE_ADRES + 'cs-icon-192.png' },
                    fcmOptions: { link: link }
                }
            });
        } catch (e) {
            if (/registration-token-not-registered|invalid-registration-token|invalid-argument/.test(e.code || ''))
                gecersiz.push(token);
            else
                console.error('Yanıt bildirimi gönderilemedi: ' + e.message);
        }
    }
    return gecersiz;
}

/* Eski Firestore zil kayıtları (artık bildirim odasında) bir kez silinir */
async function eskiZilSil() {
    try {
        const fs = getFirestore();
        let toplam = 0;
        for (;;) {
            const snap = await fs.collection('zil').limit(400).get();
            if (snap.empty) break;
            const yigin = fs.batch();
            snap.docs.forEach(d => yigin.delete(d.ref));
            await yigin.commit();
            toplam += snap.size;
        }
        if (toplam) console.log('Eski zil kayıtları silindi: ' + toplam);
    } catch (e) {
        console.error('Eski zil kayıtları silinemedi: ' + e.message);
    }
}

module.exports = { kontrol, penaltilarda, hizliAl, hizliDurumAl, hizliKirmiziAl, hizliKornerAl, hizliKontrol, hizliSkoru, hizliDurumu, hizliKirmizisi, HIZLI_API, abone, tokenlaraGonder, eskiZilSil };
