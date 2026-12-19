/*
 * TAKIM DOSYALARI: her takımın her sezonu için R2 takim/{takım no}-{sezon}.json (sunucu/VERITABANI.md → "Takım dosyaları").
 * Takımın o sezon bizim liglerimizde oynadığı bütün maçlar (lig, kupa, Avrupa, millî), maç başına bir satır.
 * Kulüplerde sezon API'nin sezon numarası (2026 = 2026-27; takvim yılıyla oynayan liglerde 2026 yılı),
 * millî takımlarda maçın takvim yılı.
 *
 * Maç bitince (index.js; son çekişte ve elle düzeltmede yeniden) iki takımın dosyası güncellenir; satır değişmediyse yazılmaz.
 * Sezon kaydı yapılan liglerin devam eden sezonları bir kez R2'deki maç içeriklerinden doldurulur (API isteği yok);
 * doldurulan sezonlar R2 takim/doldurulan2.json'da (kadro alanı eklenince baştan dolduruldu).
 * Aynı dosyanın işleri sırayla yapılır (oku, birleştir, yaz), iki iş birbirinin yazdığını ezmez.
 */

const depo = require('./depo');

const BITTI = new Set(['FT', 'AET', 'PEN']);

/* Millî takım organizasyonları (ayarlar.js LIGLER → Millî maçlar): dosya takvim yılına göre */
const MILLI = new Set([10, 1, 4, 5, 32, 960, 6, 7, 9, 22, 29, 30, 31, 33, 34, 37]);

/* Maç bilgisi: { no, gun, saat, lig, hafta, sezon, takimlar: [ev, dep], skor: [ev, dep], iy: [ev, dep] | null, durum } */
function bilgiApi(f, gun, saat, hafta) {
    const iy = f.score && f.score.halftime;
    return {
        no: f.fixture.id, gun, saat, lig: f.league.id, hafta, sezon: f.league.season,
        takimlar: [f.teams.home.id, f.teams.away.id],
        skor: [f.goals.home || 0, f.goals.away || 0],
        iy: iy && iy.home !== null && iy.home !== undefined ? [iy.home, iy.away] : null,
        durum: f.fixture.status.short
    };
}

/* Sezon dosyasındaki satırdan: "gün,lig,hafta,ev,dep,saat,durum,ev gol,dep gol" */
function bilgiSatir(no, satir, sezon) {
    const [gun, lig, hafta, ev, dep, saat, durum, eg, dg] = satir.split(',');
    return { no: Number(no), gun, saat, lig: Number(lig), hafta, sezon, takimlar: [Number(ev), Number(dep)],
        skor: [Number(eg) || 0, Number(dg) || 0], iy: null, durum };
}

const dosyaAdi = (b, takim) => 'takim/' + takim + '-' + (MILLI.has(b.lig) ? b.gun.slice(0, 4) : b.sezon) + '.json';

/*
 * Goller (VAR ile iptal edilenler çıkarılır; skordaki sayıdan fazlası, örneğin penaltı atışları, alınmaz).
 * Olay: [dakika, uzatma, taraf, tür, ayrıntı, oyuncu, ikinci oyuncu]; golün tarafı golün yazıldığı takım
 * (kendi kalesine golde oyuncu öbür takımdandır).
 */
function goller(olaylar, skor) {
    const an = e => (e[0] || 0) * 100 + (e[1] || 0);
    const hepsi = olaylar.filter(e => e[3] === 'g' && e[4] !== 'kp').sort((a, b) => an(a) - an(b));
    const iptal = new Set();
    olaylar.filter(e => e[3] === 'v' && /goal (cancelled|disallowed)/i.test(e[4] || '')).forEach(v => {
        const gol = hepsi.filter(g => !iptal.has(g) && g[2] === v[2] && an(g) <= an(v) && (!v[5] || !g[5] || g[5] === v[5]))
            .sort((a, b) => an(b) - an(a))[0];
        if (gol) iptal.add(gol);
    });
    return [0, 1].map(t => hepsi.filter(g => g[2] === t && !iptal.has(g)).slice(0, skor[t]));
}

/* Sondaki boş (null / 0) alanlar yazılmaz */
const kisa = (dizi, bos = null) => {
    const d = dizi.slice();
    while (d.length && (d[d.length - 1] === bos || d[d.length - 1] === null || d[d.length - 1] === undefined)) d.pop();
    return d;
};

/*
 * Oyuncuların dakikaları: maç içeriğindeki oyuncu istatistiğinden; yoksa kadro ve oyuncu değişikliklerinden
 * (ilk 11 çıkana kadar, yedek girdiği dakikadan; kırmızı kartla çıkan o dakikaya kadar; uzatmalı maç 120).
 */
function dakikalar(icerik, taraf, olaylar, durum) {
    const kadro = (icerik.kadro || [])[taraf];
    if (!kadro) return new Map();
    const son = durum === 'AET' || durum === 'PEN' ? 120 : 90;
    const sure = new Map();
    const giris = new Map();
    const sahada = new Set((kadro[2] || []).map(p => p[1]));
    sahada.forEach(ad => giris.set(ad, 0));
    const cik = (ad, dk) => {
        if (giris.has(ad) && !sure.has(ad)) sure.set(ad, Math.max(0, Math.min(son, dk) - giris.get(ad)));
    };
    const sirali = olaylar.filter(e => e[2] === taraf).sort((a, b) => (a[0] || 0) - (b[0] || 0) || (a[1] || 0) - (b[1] || 0));
    sirali.forEach(e => {
        if (e[3] === 'd' && e[5] && e[6]) {
            const [cikan, girdi] = sahada.has(e[6]) && !sahada.has(e[5]) ? [e[6], e[5]] : [e[5], e[6]];
            cik(cikan, e[0] || 0);
            sahada.delete(cikan);
            sahada.add(girdi);
            giris.set(girdi, e[0] || 0);
        } else if (e[3] === 'k' && (e[4] === 'k' || e[4] === 'sk') && e[5]) {
            cik(e[5], e[0] || 0);
        }
    });
    giris.forEach((_, ad) => cik(ad, son));

    /* API'nin dakikası varsa o (oynayan oyuncular) */
    const api = (icerik.oyuncu || [])[taraf];
    if (api) Object.entries(api).forEach(([ad, d]) => { if (d[0]) sure.set(ad, d[0]); });
    return sure;
}

/*
 * Takımın gözünden maçın satırı (taraf: takımın maçtaki tarafı, 0 ev sahibi). Biçim: VERITABANI.md → "Takım dosyaları".
 */
function satir(b, icerik, taraf) {
    const rakip = 1 - taraf;
    const olaylar = icerik.olaylar || [];
    const [g0, g1] = goller(olaylar, b.skor);
    const gol = [g0, g1];
    const iy = b.iy || [0, 1].map(t => gol[t].filter(g => (g[0] || 0) <= 45).length);

    const s = {
        g: b.gun, z: b.saat, l: b.lig, h: b.hafta, r: b.takimlar[rakip], y: taraf,
        s: [b.skor[taraf], b.skor[rakip]],
        iy: [iy[taraf], iy[rakip]]
    };
    if (b.durum !== 'FT') s.d = b.durum;
    if (icerik.istatistik) s.i = [icerik.istatistik[taraf] || null, icerik.istatistik[rakip] || null];

    /* Bizim goller: [dakika, uzatma, golcü, asist, tür] (tür: "p" penaltı, "kk" rakibin kendi kalesine) */
    s.gl = gol[taraf].map(g => kisa([g[0], g[1] || null, g[5] || null, g[4] === 'kk' ? null : g[6] || null,
        g[4] === 'p' ? 'p' : g[4] === 'kk' ? 'kk' : null]));
    /* Rakibin golleri: [dakika, uzatma, tür] */
    s.rg = gol[rakip].map(g => kisa([g[0], g[1] || null, g[4] === 'p' ? 'p' : g[4] === 'kk' ? 'kk' : null]));

    /* Kaçan penaltılar ve kırmızı kartlar: [dakika, uzatma, taraf (0 biz, 1 rakip), oyuncu (yalnızca bizimkiler)];
       penaltı atışlarındaki (120. dakika, uzatmasız) kaçanlar alınmaz */
    const tarafi = e => e[2] === taraf ? 0 : 1;
    const kayit = e => kisa([e[0], e[1] || null, tarafi(e), e[2] === taraf ? e[5] || null : null]);
    s.kp = olaylar.filter(e => e[3] === 'g' && e[4] === 'kp' && (e[2] === 0 || e[2] === 1) &&
        !(b.durum === 'PEN' && e[0] === 120 && !e[1])).map(kayit);
    s.kr = olaylar.filter(e => e[3] === 'k' && (e[4] === 'k' || e[4] === 'sk') && (e[2] === 0 || e[2] === 1)).map(kayit);

    /* Bizim oyuncular: { ad: [dakika, gol, asist, sarı, kırmızı] } (oynayanlar) */
    const sure = dakikalar(icerik, taraf, olaylar, b.durum);
    const o = {};
    const oyuncu = ad => o[ad] || (o[ad] = [sure.get(ad) || 0, 0, 0, 0, 0]);
    sure.forEach((dk, ad) => { if (dk > 0) oyuncu(ad); });
    gol[taraf].forEach(g => {
        if (g[4] !== 'kk' && g[5]) oyuncu(g[5])[1]++;
        if (g[4] !== 'kk' && g[6]) oyuncu(g[6])[2]++;
    });
    olaylar.filter(e => e[3] === 'k' && e[2] === taraf && e[5]).forEach(e => {
        if (e[4] === 's' || e[4] === 'sk') oyuncu(e[5])[3]++;
        if (e[4] === 'k' || e[4] === 'sk') oyuncu(e[5])[4]++;
    });
    Object.keys(o).forEach(ad => { o[ad] = kisa(o[ad], 0); });
    s.o = o;

    /* Bizim kadro: [diziliş, [ilk 11: [forma, ad, mevki, yer]], [yedekler: [forma, ad, mevki]], teknik direktör] (kadrosu olan maçta;
       teknik direktör yoksa yazılmaz) */
    const kadro = (icerik.kadro || [])[taraf];
    if (kadro && kadro[2] && kadro[2].length) {
        s.k = [kadro[0] || '', kadro[2].map(p => kisa([p[0], p[1], p[2], p[3]])), (kadro[3] || []).map(p => kisa([p[0], p[1], p[2]]))];
        if (kadro[1]) s.k.push(kadro[1]);
    }

    ['gl', 'rg', 'kp', 'kr'].forEach(a => { if (!s[a].length) delete s[a]; });
    if (!Object.keys(s.o).length) delete s.o;
    return s;
}

/* ---------- Dosyaya yazma (aynı dosyanın işleri sırayla) ---------- */

const sira = new Map();   /* dosya → son işin sözü */

function sirayla(dosya, is) {
    const once = sira.get(dosya) || Promise.resolve();
    const p = once.then(is).catch(e => console.error('Takım dosyası yazılamadı (' + dosya + '): ' + e.message));
    sira.set(dosya, p);
    p.then(() => { if (sira.get(dosya) === p) sira.delete(dosya); });
    return p;
}

/* satirlar: { maç no: satır }; dosya okunur, satırlar yazılır, değiştiyse dosya yazılır */
function guncelle(dosya, takim, satirlar) {
    return sirayla(dosya, async () => {
        const eski = await depo.oku(dosya);
        const veri = eski || { t: takim, m: {} };
        let degisti = !eski;
        for (const [no, s] of Object.entries(satirlar)) {
            if (JSON.stringify(veri.m[no]) === JSON.stringify(s)) continue;
            veri.m[no] = s;
            degisti = true;
        }
        if (degisti) await depo.yukle(dosya, JSON.stringify(veri));
    });
}

/*
 * Geçmiş maçın istatistiği sonradan değişince (opta.js): iki takımın dosyasındaki satırın yalnızca istatistiği (satır yoksa
 * dokunulmaz). b: { no, lig, gun, sezon, takimlar: [ev, dep] }
 */
function istatistikYaz(b, istatistik) {
    return Promise.all([0, 1].map(taraf => {
        const dosya = dosyaAdi(b, b.takimlar[taraf]);
        return sirayla(dosya, async () => {
            const veri = await depo.oku(dosya);
            const s = veri && veri.m && veri.m[b.no];
            if (!s) return;
            const i = [istatistik[taraf] || null, istatistik[1 - taraf] || null];
            if (JSON.stringify(s.i) === JSON.stringify(i)) return;
            s.i = i;
            await depo.yukle(dosya, JSON.stringify(veri));
        });
    }));
}

/* İki takımın satırları dosyalarına */
function macYaz(b, icerik) {
    if (!BITTI.has(b.durum) || !icerik) return Promise.resolve();
    return Promise.all([0, 1].map(taraf => {
        const takim = b.takimlar[taraf];
        return guncelle(dosyaAdi(b, takim), takim, { [b.no]: satir(b, icerik, taraf) });
    }));
}

/*
 * Maç bitince (index.js): f API'nin maçı (elle düzeltme uygulanmış), icerik maçın içeriği (olaylarla), gun ve saat
 * maçın günü ve başlama saati, hafta kısa hafta kodu.
 */
function macBitti(f, icerik, gun, saat, hafta) {
    try {
        return macYaz(bilgiApi(f, gun, saat, hafta), icerik);
    } catch (e) {
        console.error('Takım satırı kurulamadı (' + f.fixture.id + '): ' + e.message);
        return Promise.resolve();
    }
}

/* ---------- Başlangıç doldurması (sezon kaydı yapılan ligler) ---------- */

let doldurulan = null;   /* R2 takim/doldurulan2.json: ["lig-yıl", ...] (2: kadro eklenince baştan) */
let dolduruluyor = false;

/*
 * Her turda çağrılır (index.js): devam eden sezonlardan doldurulmamış olanı arkada (turu bekletmeden) doldurur.
 * sezonlar: sezon.js → devamEdenler() ([{ anahtar, yil, satirlar, biten }]).
 */
function doldur(sezonlar) {
    if (dolduruluyor) return;
    dolduruluyor = true;
    (async () => {
        if (!doldurulan) doldurulan = await depo.oku('takim/doldurulan2.json') || [];
        for (const s of sezonlar) {
            if (doldurulan.includes(s.anahtar)) continue;
            const dosyalar = new Map();   /* dosya → { takim, satirlar } */
            let sayi = 0;
            for (const no of s.biten) {
                const satirMetni = s.satirlar[no];
                if (!satirMetni) continue;
                let icerik = null;
                try {
                    icerik = await depo.oku('mac/' + no + '.json');
                } catch (e) {
                    console.error('Takım doldurma: mac/' + no + ' okunamadı: ' + e.message);
                }
                if (!icerik) continue;
                const b = bilgiSatir(no, satirMetni, s.yil);
                if (!BITTI.has(b.durum)) continue;
                [0, 1].forEach(taraf => {
                    const takim = b.takimlar[taraf];
                    const dosya = dosyaAdi(b, takim);
                    if (!dosyalar.has(dosya)) dosyalar.set(dosya, { takim, satirlar: {} });
                    dosyalar.get(dosya).satirlar[no] = satir(b, icerik, taraf);
                });
                sayi++;
            }
            for (const [dosya, { takim, satirlar }] of dosyalar) await guncelle(dosya, takim, satirlar);
            doldurulan.push(s.anahtar);
            await depo.yukle('takim/doldurulan2.json', JSON.stringify(doldurulan));
            console.log('Takım dosyaları dolduruldu: ' + s.anahtar + ' (' + sayi + ' maç, ' + dosyalar.size + ' takım)');
        }
    })().catch(e => console.error('Takım doldurma: ' + e.message)).finally(() => { dolduruluyor = false; });
}

module.exports = { macBitti, doldur, istatistikYaz, MILLI };
