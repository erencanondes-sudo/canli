/*
 * Zil kayıtlarının sunucu tarafı. Yapı: sunucu/VERITABANI.md → "Zil kayıtları".
 *
 * Bildirim odası her cihazın son halini ({ t: "z", cihaz, z, token, maclar }) gönderir. Sunucu her cihaz için iki hal tutar:
 *   istenen (odadan gelen son hal) ve yapilan (bildirim konularında gerçekten abone olunan hal). Fark burada hesaplanır:
 *   yeni maçlara abone olunur, listeden çıkanlardan (bitmiş maçlar dahil) çıkılır, anahtar değiştiyse eski anahtar çıkarılır
 *   (aynı anahtar başka cihaz kaydında o maçı istiyorsa çıkarılmaz). Hata olursa o cihaz ZIL_HATA_BEKLE sonra yeniden denenir.
 * Her şey sunucunun diskinde (DOSYA: satır satır JSON, sona eklenir; açılışta okunur, büyüyünce sıkıştırılır):
 *   { c, t, m, z }  cihazın istenen hali     { c, y: [token, maclar] }  yapılan hal     { c, sil: 1 }  cihaz silindi
 *   { bag: 1 }      odaya bağlanıldı         { son: z }  odanın "buraya kadar hepsi gitti" dediği z
 * son: odadan eksiksiz alınan son z. Bağlanınca odaya { zil_son: son } gider, oda sonrasını gönderir ve { t: "zs", z } ile bitirir;
 * ondan sonra gelen her kayıt son'u ilerletir (oda sırayla gönderir). Disk silinirse son 0 olur, oda her şeyi yeniden gönderir
 * (aynı aboneliği yeniden yapmak zararsız).
 */

const fs = require('fs');
const path = require('path');
const bildirim = require('./bildirim');

const DIZIN = process.env.STATE_DIRECTORY || '/var/lib/canli';
const DOSYA = path.join(DIZIN, 'zil.jsonl');
const ZIL_HATA_BEKLE = 10 * 60000;   /* abonelik yapılamazsa cihaz bu kadar sonra yeniden denenir */

const istenen = new Map();   /* cihaz → { t, m, z } */
const yapilan = new Map();   /* cihaz → { t, m } */
const tokenCihaz = new Map(); /* token → Set(cihaz) (istenen hallerde) */
const sira = new Set();      /* işi bekleyen cihazlar */
const hatali = new Map();    /* cihaz → bu andan önce denenmez */
let son = 0;
let hazir = false;           /* bu bağlantıda odanın "buraya kadar" mesajı geldi */
let satir = 0;
let calisiyor = false;
let zamanlayici = null;
let gonder = () => {};       /* odaya mesaj (gecersiz) */

function tokenBagla(cihaz, eski, yeni) {
    if (eski && eski !== yeni) {
        const set = tokenCihaz.get(eski);
        if (set) { set.delete(cihaz); if (!set.size) tokenCihaz.delete(eski); }
    }
    if (yeni) {
        if (!tokenCihaz.has(yeni)) tokenCihaz.set(yeni, new Set());
        tokenCihaz.get(yeni).add(cihaz);
    }
}

function istenenYaz(cihaz, hal) {
    const once = istenen.get(cihaz);
    tokenBagla(cihaz, once && once.t, hal && hal.t);
    if (hal) istenen.set(cihaz, hal);
    else istenen.delete(cihaz);
}

/* Disk yazılamazsa (dizin yok / izin yok) bellekte sürer: sunucu yeniden başlayınca oda her şeyi yeniden gönderir */
let diskHata = false;
function ekle(kayit) {
    try {
        fs.appendFileSync(DOSYA, JSON.stringify(kayit) + '\n');
        satir++;
    } catch (e) {
        if (!diskHata) console.error('Zil kayıtları diske yazılamıyor (' + DIZIN + '): ' + e.message);
        diskHata = true;
    }
}

/* Açılışta diskten okunur; satır sayısı kayıt sayısının çok üstündeyse dosya bugünkü halle yeniden yazılır */
function yukle() {
    try { fs.mkdirSync(DIZIN, { recursive: true }); } catch (e) {}
    let metin = '';
    try { metin = fs.readFileSync(DOSYA, 'utf8'); } catch (e) {}
    let bagli = false;
    for (const s of metin.split('\n')) {
        if (!s) continue;
        let k;
        try { k = JSON.parse(s); } catch (e) { continue; }
        satir++;
        if (k.bag) bagli = false;
        else if (k.son !== undefined) { son = Math.max(son, k.son); bagli = true; }
        else if (k.sil) { istenenYaz(k.c, null); yapilan.delete(k.c); }
        else if (k.y) yapilan.set(k.c, { t: k.y[0], m: k.y[1] });
        else if (k.t) { istenenYaz(k.c, { t: k.t, m: k.m, z: k.z }); if (bagli) son = Math.max(son, k.z); }
    }
    for (const cihaz of new Set([...istenen.keys(), ...yapilan.keys()]))
        if (farkli(cihaz)) sira.add(cihaz);
    if (satir > 2 * (istenen.size + yapilan.size) + 1000) sikistir();
    console.log('Zil kayıtları: ' + istenen.size + ' cihaz, son ' + son + ', bekleyen ' + sira.size);
}

function sikistir() {
    if (diskHata) return;
    const satirlar = [JSON.stringify({ son })];
    for (const [c, h] of istenen) satirlar.push(JSON.stringify({ c, t: h.t, m: h.m, z: h.z }));
    for (const [c, h] of yapilan) satirlar.push(JSON.stringify({ c, y: [h.t, h.m] }));
    try {
        fs.writeFileSync(DOSYA + '.yeni', satirlar.join('\n') + '\n');
        fs.renameSync(DOSYA + '.yeni', DOSYA);
        satir = satirlar.length;
    } catch (e) {
        console.error('Zil dosyası sıkıştırılamadı: ' + e.message);
    }
}

function farkli(cihaz) {
    const i = istenen.get(cihaz);
    const y = yapilan.get(cihaz);
    if (!i || !y) return !!i || (!!y && y.m.length > 0);
    return i.t !== y.t || JSON.stringify(i.m) !== JSON.stringify(y.m);
}

/* Odaya bağlanınca: aldığımız son z */
function baglandi(ws) {
    hazir = false;
    gonder = mesaj => ws.send(JSON.stringify(mesaj));
    ekle({ bag: 1 });
    gonder({ zil_son: son });
}

/* Odadan gelen: cihazın son hali ya da "buraya kadar" */
function al(is) {
    if (is.t === 'zs') {
        son = Math.max(son, is.z);
        hazir = true;
        ekle({ son });
        if (satir > 2 * (istenen.size + yapilan.size) + 1000) sikistir();
        return;
    }
    const once = istenen.get(is.cihaz);
    if (!once || is.z > once.z) {
        istenenYaz(is.cihaz, { t: is.token, m: is.maclar, z: is.z });
        ekle({ c: is.cihaz, t: is.token, m: is.maclar, z: is.z });
        hatali.delete(is.cihaz);
        if (farkli(is.cihaz)) sira.add(is.cihaz);
    }
    if (hazir) son = Math.max(son, is.z);
    calis();
}

/* Bir cihazın aboneliği istenen hale getirilir */
async function uygula(cihaz) {
    const i = istenen.get(cihaz);
    const y = yapilan.get(cihaz) || { t: null, m: [] };
    /* Aynı anahtarla başka cihaz kaydının istediği maçlardan çıkılmaz */
    const baskasi = token => new Set([...(tokenCihaz.get(token) || [])].filter(c => c !== cihaz)
        .flatMap(c => istenen.get(c).m));
    const gecersiz = [];
    if (y.t && (!i || y.t !== i.t)) {
        const kalan = baskasi(y.t);
        gecersiz.push(...await bildirim.abone(y.t, [], y.m.filter(no => !kalan.has(no))));
    }
    if (i) {
        const ayni = y.t === i.t;
        const kalan = baskasi(i.t);
        const cikar = ayni ? y.m.filter(no => !i.m.includes(no) && !kalan.has(no)) : [];
        const ekleL = ayni ? i.m.filter(no => !y.m.includes(no)) : i.m;
        gecersiz.push(...await bildirim.abone(i.t, ekleL, cikar));
    }
    for (const token of gecersiz) tokenSil(token);
    if (gecersiz.includes(i && i.t)) return;
    if (i) {
        yapilan.set(cihaz, { t: i.t, m: i.m });
        ekle({ c: cihaz, y: [i.t, i.m] });
    } else {
        yapilan.delete(cihaz);
        ekle({ c: cihaz, sil: 1 });
    }
}

/* Geçersiz anahtar: o anahtarlı cihazlar silinir, odaya bildirilir */
function tokenSil(token) {
    for (const cihaz of [...(tokenCihaz.get(token) || [])]) {
        istenenYaz(cihaz, null);
        yapilan.delete(cihaz);
        sira.delete(cihaz);
        ekle({ c: cihaz, sil: 1 });
    }
    for (const [cihaz, h] of yapilan)
        if (h.t === token) { yapilan.delete(cihaz); ekle({ c: cihaz, sil: 1 }); }
    try { gonder({ gecersiz: token }); } catch (e) {}
}

/* Bekleyen cihazlar sırayla; hata alan ZIL_HATA_BEKLE sonra yeniden */
async function calis() {
    if (calisiyor) return;
    calisiyor = true;
    try {
        for (;;) {
            const simdi = Date.now();
            const cihaz = [...sira].find(c => (hatali.get(c) || 0) <= simdi);
            if (!cihaz) break;
            sira.delete(cihaz);
            if (!farkli(cihaz)) continue;
            try {
                await uygula(cihaz);
                hatali.delete(cihaz);
            } catch (e) {
                console.error('Zil aboneliği yapılamadı: ' + e.message);
                hatali.set(cihaz, Date.now() + ZIL_HATA_BEKLE);
                sira.add(cihaz);
            }
        }
    } finally {
        calisiyor = false;
    }
    clearTimeout(zamanlayici);
    if (sira.size) {
        const en = Math.min(...[...sira].map(c => hatali.get(c) || 0));
        zamanlayici = setTimeout(calis, Math.max(1000, en - Date.now()));
    }
}

module.exports = { yukle, baglandi, al, calis };
