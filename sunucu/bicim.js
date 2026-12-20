/*
 * API'den gelen veriyi veritabanına yazılacak kısa biçime çevirir.
 * Biçimin açıklaması: VERITABANI.md
 */

const A = require('./ayarlar');

/* Adlardaki HTML kodlarını çevirir (O&apos;Nien → O'Nien) */
const KOD = { '&apos;': "'", '&#39;': "'", '&quot;': '"', '&amp;': '&', '&lt;': '<', '&gt;': '>' };
const ad = s => s ? String(s).replace(/&(apos|#39|quot|amp|lt|gt);/g, k => KOD[k]) : null;

const TUR = { Goal: 'g', Card: 'k', subst: 'd', Var: 'v' };

const AYRINTI = {
    'Normal Goal': 'n',
    'Own Goal': 'kk',
    'Penalty': 'p',
    'Missed Penalty': 'kp',
    'Yellow Card': 's',
    'Red Card': 'k',
    'Second Yellow card': 'sk'
};

/*
 * Kart nedeni (API'nin "comments" alanı ya da ESPN'in kart yazısı) → kısa kod (sitede Türkçesi yazılır).
 * Listede olmayan neden yazılmaz.
 */
const KART_NEDENI = [
    [/professional foul|tactical foul/i, 'tf'],
    [/denial|goal ?scoring opportunity|last man/i, 'gf'],
    [/violent|elbow|headbutt|spitting/i, 'sh'],
    [/serious foul play|dangerous|reckless|high foot/i, 'to'],
    [/hand ?ball|handling/i, 'e'],
    [/argu|dissent|protest|disagreement/i, 'i'],
    [/time ?wasting|delay/i, 'z'],
    [/simulation|diving/i, 'r'],
    [/unsport|unsporting|bad behaviour|bad behavior/i, 's'],
    [/holding|shirt pull|pulling/i, 'tu'],
    [/tripping|trip/i, 'c'],
    [/celebration|removing shirt|shirt removal/i, 'sv'],
    [/foul|tackle|challenge|pushing|charging|kicking/i, 'f']
];
const kartNedeni = metin => {
    if (!metin) return null;
    const bul = KART_NEDENI.find(([re]) => re.test(metin));
    return bul ? bul[1] : null;
};

/* Maç istatistiklerinin sırası (VERITABANI.md'deki tabloyla aynı) */
const ISTATISTIK = [
    'Shots on Goal', 'Shots off Goal', 'Total Shots', 'Blocked Shots',
    'Shots insidebox', 'Shots outsidebox', 'Fouls', 'Corner Kicks', 'Offsides',
    'Ball Possession', 'Yellow Cards', 'Red Cards', 'Goalkeeper Saves',
    'Total passes', 'Passes accurate', 'Passes %', 'expected_goals',
    'goals_prevented', 'Free Kicks'
];

/* API'nin [{ type, value }, ...] istatistik listesi → İstatistik sırasındaki dizi */
function istatistikDizisi(liste) {
    const d = {};
    (liste || []).forEach(s => { d[s.type] = s.value; });
    return ISTATISTIK.map(k => sayi(d[k]));
}

/* "46%" → 46, "1.20" → 1.2, boş → null */
/* Oyuncu istatistiklerinin sırası (API-Football'un oyuncu kaydındaki [grup, alan]); site aynı sırayla okur */
const OYUNCU_ALANLARI = [
    ['games', 'minutes'],          /* 0 oynadığı dakika */
    ['games', 'substitute'],       /* 1 yedekten girdi (1 / 0) */
    ['goals', 'total'],            /* 2 gol */
    ['goals', 'assists'],          /* 3 asist */
    ['shots', 'total'],            /* 4 toplam şut */
    ['shots', 'on'],               /* 5 isabetli şut */
    ['offsides', null],            /* 6 ofsayt */
    ['passes', 'total'],           /* 7 toplam pas */
    ['passes', 'key'],             /* 8 kilit pas */
    ['passes', 'accuracy'],        /* 9 pas isabeti (%) */
    ['tackles', 'total'],          /* 10 top kapma */
    ['tackles', 'blocks'],         /* 11 şut engelleme */
    ['tackles', 'interceptions'],  /* 12 pas arası */
    ['duels', 'total'],            /* 13 ikili mücadele */
    ['duels', 'won'],              /* 14 kazanılan ikili mücadele */
    ['dribbles', 'attempts'],      /* 15 çalım denemesi */
    ['dribbles', 'success'],       /* 16 başarılı çalım */
    ['dribbles', 'past'],          /* 17 çalımlanma */
    ['fouls', 'committed'],        /* 18 yaptığı faul */
    ['fouls', 'drawn'],            /* 19 maruz kaldığı faul */
    ['cards', 'yellow'],           /* 20 sarı kart */
    ['cards', 'red'],              /* 21 kırmızı kart */
    ['goals', 'saves']             /* 22 kurtarış */
];

function sayi(v) {
    if (v === null || v === undefined || v === '') return null;
    const n = parseFloat(String(v));
    return isNaN(n) ? null : n;
}

/* Olay: [dakika, uzatma, taraf, tür, ayrıntı, oyuncu, ikinci oyuncu] */
/*
 * Kadrodaki oyuncu adları: oyuncu no → ad. API olaylarda adı kadrodakinden farklı (kısaltılmış) yazabiliyor;
 * olaylarda kadrodaki ad kullanılır ki sitede kadrodaki oyuncuyla eşleşsin (kart, gol, değişiklik).
 */
function kadroAdlari(f) {
    const adlar = new Map();
    (f.lineups || []).forEach(t => [...(t.startXI || []), ...(t.substitutes || [])].forEach(p => {
        if (p && p.player && p.player.id && p.player.name) adlar.set(p.player.id, ad(p.player.name));
    }));
    return adlar;
}

/* adlar: kadrodaki adlar (verilmezse maçın kendi kadrosundan; canlı listede kadro gelmediği için sunucu saklayıp verir) */
function olaylar(f, adlar = kadroAdlari(f)) {
    const ev = f.teams.home.id;
    const isim = o => (o && o.id && adlar.get(o.id)) || ad((o || {}).name);
    return (f.events || []).map(e => [
        (e.time || {}).elapsed,
        (e.time || {}).extra,
        (e.team || {}).id === ev ? 0 : (e.team || {}).id ? 1 : null,
        TUR[e.type] || e.type,
        e.type === 'subst' ? null : (AYRINTI[e.detail] || e.detail || null),
        isim(e.player),
        isim(e.assist),
        e.type === 'Card' ? kartNedeni(e.comments) : null
    ]);
}

/* Olayın sonundaki boş alanlar yazılmaz: [3, null, 0, "g", "n", "A. Antunes", null] → [3, null, 0, "g", "n", "A. Antunes"] */
function kisaOlay(e) {
    const o = e.slice();
    while (o.length && o[o.length - 1] === null) o.pop();
    return o;
}

/* Kupa turlarının kısa kodu (sitede adı yazılır) */
const TUR_KODU = {
    'Final': 'F', 'Semi-finals': 'YF', 'Quarter-finals': 'CF',
    'Round of 16': 'S16', 'Round of 32': 'S32', 'Round of 64': 'S64',
    'Group Stage': 'G', 'Play-offs': 'PO', 'Knockout Round Play-offs': 'PO'
};

/* Hafta: "Regular Season - 9" → 9; "3rd Round" → 3T; kupa turu → kısa kod; bilinmeyen olduğu gibi (virgülsüz) */
function hafta(r) {
    if (!r) return '';
    let m = /^Regular Season - (\d+)$/.exec(r);
    if (m) return m[1];
    m = /^(\d+)(st|nd|rd|th) Round$/.exec(r);
    if (m) return m[1] + 'T';
    /* Avrupa kupaları: lig aşaması hafta gibi, ön elemeler "2Ö" */
    m = /^League Stage - (\d+)$/.exec(r);
    if (m) return m[1];
    m = /^(\d+)(st|nd|rd|th) Qualifying Round$/.exec(r);
    if (m) return m[1] + 'Ö';
    return TUR_KODU[r] || String(r).replace(/,/g, ' ');
}

/* Türkiye saatiyle başlama saati: "2030" */
function saat(ts) {
    return new Date(ts * 1000)
        .toLocaleTimeString('en-GB', { timeZone: A.SAAT_DILIMI, hour: '2-digit', minute: '2-digit' })
        .replace(':', '');
}

/*
 * Durum: başlamadıysa boş; diğerlerinde API'nin kodu (1H, HT, FT, PST…).
 * Oynanan devrede (1H, 2H, ET) devrenin başladığı an eklenir (index.js verir): dakika yazılmaz, site hesaplar.
 */
function durum(f) {
    const s = f.fixture.status;
    return s.short === 'NS' ? '' : s.short;
}

/*
 * Canlı skor satırı (RTDB): "lig,hafta,ev,dep,saat,durum,ev gol,dep gol". Sondaki boşlar yazılmaz.
 * ertesi: maç listenin gününden sonraki takvim gününde başlıyor (00:00–06:59): saatin sonuna "+" eklenir.
 * devre: oynanan devrede durum yerine "2H3725" (devre + başlama saatinden kaç saniye sonra başladığı).
 */
/* kirmizi: [ev, dep] kırmızı kart sayısı (verilmezse yazılmaz; 0 boş) */
function satir(f, ertesi, devre, kirmizi, istatistik) {
    const alan = [
        f.league.id,
        hafta(f.league.round),
        f.teams.home.id,
        f.teams.away.id,
        saat(f.fixture.timestamp) + (ertesi ? '+' : ''),
        devre || durum(f),
        f.goals.home === null ? '' : f.goals.home,
        f.goals.away === null ? '' : f.goals.away,
        kirmizi && kirmizi[0] || '',
        kirmizi && kirmizi[1] || '',
        /* Canlı maçta istatistik (11–22. alan): topla oynama, şut, isabetli şut, korner, sarı kart, ofsayt; her biri ev, dep */
        ...(istatistik || []).map(v => v === null || v === undefined ? '' : v)
    ].map(String);
    while (alan.length && alan[alan.length - 1] === '') alan.pop();
    return alan.join(',');
}

/*
 * Maç dokümanının içeriği: { durum, istatistik, kadro, puan, oyuncu, olaylar } (tamamı gzip ile sıkıştırılıp yazılır).
 * olay verilirse (maç bitince) olaylar da yazılır; doküman tam olur.
 */
function macDokumani(f, olay) {

    const taraflar = [f.teams.home.id, f.teams.away.id];
    const taraf = (liste, id) => (liste || []).find(x => x.team.id === id);

    const istatistik = taraflar.map(id => {
        const t = taraf(f.statistics, id);
        return t ? istatistikDizisi(t.statistics) : null;
    });

    const kadro = taraflar.map(id => {
        const t = taraf(f.lineups, id);
        if (!t) return null;
        return [
            t.formation || null,
            ad(t.coach && t.coach.name),
            /* Alt liglerde API ilk 11 ya da yedekleri hiç göndermeyebiliyor */
            (t.startXI || []).filter(p => p && p.player).map(p => [p.player.number, ad(p.player.name), p.player.pos, p.player.grid]),
            (t.substitutes || []).filter(p => p && p.player).map(p => [p.player.number, ad(p.player.name), p.player.pos])
        ];
    });

    /* Oyuncu puanları: [{ oyuncu adı: puan }, { … }] (API'de yoksa null; maç sırasında da değişir) */
    const puan = taraflar.map(id => {
        const t = taraf(f.players, id);
        if (!t) return null;
        const d = {};
        (t.players || []).forEach(p => {
            const r = sayi(((p.statistics || [])[0] || {}).games && p.statistics[0].games.rating);
            if (p.player && p.player.name && r !== null) d[ad(p.player.name)] = r;
        });
        return Object.keys(d).length ? d : null;
    });

    /*
     * Oyuncu istatistikleri: [{ oyuncu adı: [değerler] }, { … }] (oynayan oyuncular; API'de yoksa null; maç sırasında da değişir).
     * Değerlerin sırası OYUNCU_ALANLARI'ndaki gibi; boş değer 0, sondaki 0'lar yazılmaz.
     * Pas isabeti yüzde: API isabetli pas sayısı verirse toplam pasa bölünür.
     */
    const oyuncu = taraflar.map(id => {
        const t = taraf(f.players, id);
        if (!t) return null;
        const d = {};
        (t.players || []).forEach(p => {
            const s = (p.statistics || [])[0];
            if (!p.player || !p.player.name || !s || !s.games || !(sayi(s.games.minutes) > 0)) return;
            const deger = OYUNCU_ALANLARI.map(([grup, alan]) => {
                if (grup === 'games' && alan === 'substitute') return s.games.substitute ? 1 : 0;
                const v = s[grup] && typeof s[grup] === 'object' ? s[grup][alan] : s[grup];
                if (grup === 'passes' && alan === 'accuracy') {
                    const n = sayi(v), toplam = sayi(s.passes && s.passes.total);
                    if (n === null) return 0;
                    if (String(v).includes('%')) return Math.round(n);
                    return toplam > 0 ? Math.min(100, Math.round(n / toplam * 100)) : 0;
                }
                return sayi(v) || 0;
            });
            while (deger.length && deger[deger.length - 1] === 0) deger.pop();
            d[ad(p.player.name)] = deger;
        });
        return Object.keys(d).length ? d : null;
    });

    const dokuman = {
        durum: f.fixture.status.short,
        istatistik: istatistik.some(Boolean) ? istatistik : null,
        kadro: kadro.some(Boolean) ? kadro : null,
        puan: puan.some(Boolean) ? puan : null,
        oyuncu: oyuncu.some(Boolean) ? oyuncu : null
    };
    if (olay) dokuman.olaylar = olay.map(kisaOlay);
    return dokuman;
}

module.exports = { olaylar, kadroAdlari, kisaOlay, satir, macDokumani, istatistikDizisi, ad, hafta, saat, kartNedeni };
