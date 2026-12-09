/*
 * LOGOLAR: takım ve lig logoları iki boyda (64 ve 128 piksel, WebP) paket dosyaları olarak R2'ye (sunucu/VERITABANI.md → "Logolar").
 *
 *   R2 logo/dizin.json         : { s: paket sürümü, z: hazırlandığı an (ms), i: işleme sürümü (ISLEM), l: { "t645": { h: özet, v: eklendiği/değiştiği sürüm } } }
 *   R2 logo/64-{s}.bin, 128-{s}.bin       : bütün logolar (site ilk girişte indirir)
 *   R2 logo/ek64-{s}.bin, ek128-{s}.bin   : yalnızca bu sürümde eklenen ya da değişen logolar (APK gömülü sürümünden sonrakileri sırayla indirir)
 *   R2 logo/kapali.json        : { s: sürüm, t: [takım no] } logosu gösterilmeyen takımlar (şikâyet); yönetim sayfasından
 *
 * Paket: 4 bayt (büyük sonlu) başlık uzunluğu, başlık (JSON { "t645": [konum, uzunluk], "l203": [...] }), ardından logolar arka arkaya.
 * Logolar API-Football'un resim adresinden (API hakkından düşmez) yavaşça indirilir; paket PAKET_ARALIK'ta bir yeniden hazırlanır
 * (yeni takımlar ve değişen logolar). Kapalı takımların logosu pakete konmaz. Sürümler gün odasından (v.logo, v.kapali) telefona gider.
 */

const crypto = require('crypto');
const sharp = require('sharp');
const A = require('./ayarlar');
const depo = require('./depo');

const ADRES = 'https://media.api-sports.io/football/';
const BOYLAR = [64, 128];
const PAKET_ARALIK = 90 * 864e5;   /* 3 ay */
const BEKLE = 250;                 /* iki resim isteği arası (ms) */
/* İşleme biçiminin sürümü: değişince (ör. boş kenar kırpma eklendi) bütün logolar yeniden hazırlanır */
const ISLEM = 2;

let dizin = null;
let kapali = null;
let hazirlaniyor = false;

/* Gün odasına giden sürümler: { logo, kapali } (henüz yoksa boş) */
function surumler() {
    const v = {};
    if (dizin && dizin.s) v.logo = dizin.s;
    if (kapali && kapali.s) v.kapali = kapali.s;
    return v;
}

async function yukle() {
    if (!dizin) dizin = await depo.oku('logo/dizin.json') || { s: 0, z: 0, l: {} };
    if (!kapali) kapali = await depo.oku('logo/kapali.json') || { s: 0, t: [] };
}

/*
 * Bir logo: PNG indirilir, etrafındaki boş (saydam ya da düz renk) kenar kırpılır (logolar kutuyu aynı oranda doldursun),
 * iki boya küçültülür: kare, saydam kenarlı, her yanda %4 boşluk.
 */
async function indir(yol) {
    const cevap = await fetch(ADRES + yol, { signal: AbortSignal.timeout(15000) });
    if (cevap.status === 404) return null;
    if (!cevap.ok) throw new Error('Logo indirilemedi (' + yol + '): ' + cevap.status);
    const ham = Buffer.from(await cevap.arrayBuffer());
    const h = crypto.createHash('sha1').update(ham).digest('hex').slice(0, 12);
    const boylar = {};
    let kirpik = ham;
    try {
        kirpik = await sharp(ham).trim().png().toBuffer();
    } catch (e) {}
    const saydam = { r: 0, g: 0, b: 0, alpha: 0 };
    for (const b of BOYLAR) {
        const ic = Math.round(b * .92);
        const kenar = (b - ic) / 2;
        boylar[b] = await sharp(kirpik).resize(ic, ic, { fit: 'contain', background: saydam })
            .extend({ top: Math.floor(kenar), bottom: Math.ceil(kenar), left: Math.floor(kenar), right: Math.ceil(kenar), background: saydam })
            .webp({ quality: 80, alphaQuality: 90 }).toBuffer();
    }
    return { h, boylar };
}

function paket(logolar) {
    const baslik = {};
    let konum = 0;
    for (const [ad, veri] of logolar) {
        baslik[ad] = [konum, veri.length];
        konum += veri.length;
    }
    const metin = Buffer.from(JSON.stringify(baslik));
    const uzunluk = Buffer.alloc(4);
    uzunluk.writeUInt32BE(metin.length);
    return Buffer.concat([uzunluk, metin, ...logolar.map(([, veri]) => veri)]);
}

/* Paketten logolar: ad → bayt (paket yoksa boş) */
function paketAc(veri) {
    const logolar = new Map();
    if (!veri || veri.length < 4) return logolar;
    const uzunluk = veri.readUInt32BE(0);
    const baslik = JSON.parse(veri.subarray(4, 4 + uzunluk).toString());
    const bas = 4 + uzunluk;
    for (const [ad, [konum, boy]] of Object.entries(baslik)) logolar.set(ad, veri.subarray(bas + konum, bas + konum + boy));
    return logolar;
}

/*
 * Her turda çağrılır (index.js): paket hiç yoksa ya da PAKET_ARALIK geçtiyse arka planda (turu bekletmeden) yeniden hazırlanır.
 * takimlar: bilinen bütün takım numaraları (takim.json).
 */
function adim(takimlar) {
    if (hazirlaniyor) return;
    hazirlaniyor = true;
    (async () => {
        await yukle();
        if (dizin.s && Date.now() - dizin.z < PAKET_ARALIK && dizin.i === ISLEM) return;
        await hazirla(takimlar);
    })().catch(e => console.error('Logolar: ' + e.message)).finally(() => { hazirlaniyor = false; });
}

async function hazirla(takimlar) {
    const yeni = dizin.s + 1;
    const kapaliSet = new Set(kapali.t.map(String));
    const adlar = [...takimlar].map(no => 't' + no).concat(A.LIGLER.map(l => 'l' + l.no));
    const tam = { 64: [], 128: [] };
    const ek = { 64: [], 128: [] };
    const l = {};
    let hata = 0;
    console.log('Logolar hazırlanıyor (' + adlar.length + ' logo, sürüm ' + yeni + ')');

    /* Bu sefer indirilemeyen logo önceki paketteki haliyle kalır */
    const eski = {};
    for (const b of BOYLAR) eski[b] = dizin.s ? paketAc(await depo.okuHam('logo/' + b + '-' + dizin.s + '.bin')) : new Map();

    for (const ad of adlar) {
        if (ad[0] === 't' && kapaliSet.has(ad.slice(1))) continue;
        let logo = null;
        try {
            logo = await indir((ad[0] === 't' ? 'teams/' : 'leagues/') + ad.slice(1) + '.png');
        } catch (e) {
            hata++;
            if (dizin.l[ad] && eski[64].has(ad) && eski[128].has(ad))
                logo = { h: dizin.l[ad].h, boylar: { 64: eski[64].get(ad), 128: eski[128].get(ad) } };
        }
        await new Promise(r => setTimeout(r, BEKLE));
        if (!logo) continue;
        const once = dizin.l[ad];
        const degisti = !once || once.h !== logo.h || dizin.i !== ISLEM;
        l[ad] = { h: logo.h, v: degisti ? yeni : once.v };
        for (const b of BOYLAR) {
            tam[b].push([ad, logo.boylar[b]]);
            if (degisti) ek[b].push([ad, logo.boylar[b]]);
        }
    }

    for (const b of BOYLAR) {
        await depo.yukle('logo/' + b + '-' + yeni + '.bin', paket(tam[b]));
        await depo.yukle('logo/ek' + b + '-' + yeni + '.bin', paket(ek[b]));
    }
    dizin = { s: yeni, z: Date.now(), i: ISLEM, l };
    await depo.yukle('logo/dizin.json', JSON.stringify(dizin));
    console.log('Logolar hazır: sürüm ' + yeni + ', ' + tam[64].length + ' logo (' + ek[64].length + ' yeni ya da değişen, ' +
        hata + ' indirilemedi); 64 paketi ' + Math.round(paket(tam[64]).length / 1024) + ' KB, 128 paketi ' +
        Math.round(paket(tam[128]).length / 1024) + ' KB');
}

/* Yönetim sayfasından: takımın logosu kapatılır / açılır (sürüm ilerler, telefonlar listeyi yeniden alır) */
async function kapat(takim, kapalimi) {
    await yukle();
    const no = Number(takim);
    if (!no) return;
    const var_ = kapali.t.includes(no);
    if (var_ === kapalimi) return;
    kapali = { s: kapali.s + 1, t: kapalimi ? [...kapali.t, no] : kapali.t.filter(x => x !== no) };
    await depo.yukle('logo/kapali.json', JSON.stringify(kapali));
    console.log('Logo ' + (kapalimi ? 'kapatıldı' : 'açıldı') + ': takım ' + no);
}

module.exports = { adim, surumler, kapat, yukle };
