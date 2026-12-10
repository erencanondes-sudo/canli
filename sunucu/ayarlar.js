/* Sunucunun bütün ayarları. Değiştirmek için yalnızca bu dosyaya dokunulur. */

module.exports = {

    PROJE: 'canli-b4406',
    R2_KOVA: 'canli',               /* Cloudflare R2: gün listesi ve Özet dosyaları (anahtarlar /etc/canli/anahtar.env) */
    SITE_ADRES: 'https://deneme.co.uk/',   /* bildirime basınca açılan adres */
    SAAT_DILIMI: 'Europe/Istanbul',

    /* Ligler (sitedeki sırayla aynı) */
    LIGLER: [
        /* Millî maçlar */
        { no: 1, ad: 'Dünya Kupası' },
        { no: 4, ad: 'Avrupa Şampiyonası' },
        { no: 5, ad: 'Uluslar Ligi' },
        { no: 32, ad: 'DK Elemeleri - Avrupa' },
        { no: 960, ad: 'Avrupa Şampiyonası Elemeleri' },
        { no: 6, ad: 'Afrika Uluslar Kupası' },
        { no: 7, ad: 'Asya Kupası' },
        { no: 9, ad: 'Copa América' },
        { no: 22, ad: 'Gold Cup' },
        { no: 29, ad: 'DK Elemeleri - Afrika' },
        { no: 30, ad: 'DK Elemeleri - Asya' },
        { no: 31, ad: 'DK Elemeleri - CONCACAF' },
        { no: 33, ad: 'DK Elemeleri - Okyanusya' },
        { no: 34, ad: 'DK Elemeleri - Güney Amerika' },
        { no: 37, ad: 'DK Elemeleri - Play-off' },
        /* Avrupa kupaları */
        { no: 2, ad: 'Şampiyonlar Ligi' },
        { no: 3, ad: 'Avrupa Ligi' },
        { no: 848, ad: 'Konferans Ligi' },
        /* 1. ligler */
        { no: 203, ad: 'Süper Lig' },
        { no: 39, ad: 'Premier League' },
        { no: 78, ad: 'Bundesliga' },
        { no: 140, ad: 'La Liga' },
        { no: 135, ad: 'Serie A' },
        { no: 61, ad: 'Ligue 1' },
        /* Millî hazırlık maçları: büyük 6 ligin ardından */
        { no: 10, ad: 'Hazırlık Maçları' },
        /* Diğer 1. ligler */
        { no: 88, ad: 'Eredivisie' },
        { no: 144, ad: 'Pro League' },
        { no: 197, ad: 'Super League' },
        { no: 179, ad: 'Premiership' },
        { no: 207, ad: 'Super League' },
        { no: 119, ad: 'Superliga' },
        { no: 103, ad: 'Eliteserien' },
        { no: 113, ad: 'Allsvenskan' },
        { no: 283, ad: 'Liga I' },
        { no: 218, ad: 'Bundesliga' },
        { no: 244, ad: 'Veikkausliiga' },
        { no: 71, ad: 'Série A' },
        { no: 128, ad: 'Liga Profesional' },
        { no: 253, ad: 'MLS' },
        { no: 307, ad: 'Saudi Pro League' },
        { no: 305, ad: 'Stars League' },
        { no: 106, ad: 'Ekstraklasa' },
        { no: 286, ad: 'Super Liga' },
        { no: 333, ad: 'Premier League' },
        { no: 345, ad: 'Czech Liga' },
        { no: 188, ad: 'A-League' },
        { no: 332, ad: 'Super Liga' },
        { no: 169, ad: 'Super League' },
        { no: 419, ad: 'Premyer Liqa' },
        /* Kupalar */
        { no: 143, ad: 'Kral Kupası' },
        { no: 556, ad: 'İspanya Süper Kupası' },
        { no: 206, ad: 'Türkiye Kupası' },
        { no: 551, ad: 'Türkiye Süper Kupası' },
        { no: 45, ad: 'FA Cup' },
        { no: 48, ad: 'EFL Cup' },
        { no: 528, ad: 'Community Shield' },
        { no: 66, ad: 'Fransa Kupası' },
        { no: 526, ad: 'Fransa Süper Kupası' },
        { no: 137, ad: 'İtalya Kupası' },
        { no: 547, ad: 'İtalya Süper Kupası' },
        { no: 81, ad: 'DFB Pokal' },
        { no: 529, ad: 'Almanya Süper Kupası' },
        { no: 90, ad: 'Hollanda Kupası' },
        { no: 543, ad: 'Hollanda Süper Kupası' },
        { no: 147, ad: 'Belçika Kupası' },
        { no: 519, ad: 'Belçika Süper Kupası' },
        { no: 199, ad: 'Yunanistan Kupası' },
        { no: 181, ad: 'İskoçya Kupası' },
        { no: 185, ad: 'İskoçya Lig Kupası' },
        { no: 209, ad: 'İsviçre Kupası' },
        { no: 121, ad: 'Danimarka Kupası' },
        { no: 105, ad: 'Norveç Kupası' },
        { no: 115, ad: 'İsveç Kupası' },
        /* 2. ligler */
        { no: 204, ad: '1. Lig' },
        { no: 40, ad: 'Championship' },
        { no: 79, ad: '2. Bundesliga' },
        { no: 141, ad: 'Segunda División' },
        { no: 136, ad: 'Serie B' },
        { no: 62, ad: 'Ligue 2' },
        { no: 89, ad: 'Eerste Divisie' },
        { no: 145, ad: 'Challenger Pro League' },
        { no: 494, ad: 'Super League 2' },
        { no: 180, ad: 'Championship' },
        { no: 208, ad: 'Challenge League' },
        { no: 120, ad: '1. Division' },
        { no: 104, ad: 'OBOS-ligaen' },
        { no: 114, ad: 'Superettan' },
        /* 3. ligler */
        { no: 435, ad: 'Primera RFEF 1' },
        { no: 436, ad: 'Primera RFEF 2' },
        { no: 205, ad: '2. Lig' },
        { no: 41, ad: 'League One' },
        { no: 42, ad: 'League Two' },
        { no: 63, ad: 'National' },
        { no: 138, ad: 'Serie C - A' },
        { no: 942, ad: 'Serie C - B' },
        { no: 943, ad: 'Serie C - C' },
        { no: 80, ad: '3. Liga' }
    ],

    /* Canlı skor yalnızca bu saatler arasında çekilir (Türkiye saati, gece yarısını geçebilir) */
    CANLI_SAAT: ['12:30', '07:00'],
    GUN_KAYMA: 7,                   /* maçın günü = başlama saati − 7 saat (07:00'den önce başlayan önceki güne yazılır) */
    BUGUN_KAYMA: 4,                 /* "bugün" = şu an − 4 saat (gün 04:00'te değişir, sitede de aynı) */
    SABAH: [4, 7],                  /* 04:00–06:59 başlayan maç kendi takvim gününün listesine de yazılır */
    TUR_ARALIK: 20000,              /* canlı saatlerde: canlı skor ve yazma 20 sn */
    SEZON_TUR_ISTEK: 10,            /* sezon işi (sezon.js) bir turda en fazla bu kadar API isteği yapar */
    ODA_GUN_SAKLA: 4,               /* gün odaları dünden eskiyse boşaltılır; geriye bu kadar güne bakılır (R2'de kalır) */
    BEKLEME_ARALIK: 60000,          /* canlı saatler dışında: yalnızca fikstür ve maç sonları, 1 dk */
    DETAY_ARALIK: 2 * 60000,        /* canlı maç detayı: 2 dk */
    ESPN_LIGLER: [                  /* bu liglerde ESPN ikinci kaynak (espn.js): API-Football lig no → ESPN kodu */
        { no: 203, kod: 'tur.1' },  /* Süper Lig */
        { no: 144, kod: 'bel.1' },  /* Belçika Pro League */
        { no: 180, kod: 'sco.2' }   /* İskoçya Championship */
    ],
    OPTA_LIGLER: [                  /* bu liglerde ESPN'den Opta istatistikleri (opta.js): API-Football lig no → ESPN kodu */
        { no: 39, kod: 'eng.1' },   /* Premier League */
        { no: 140, kod: 'esp.1' },  /* La Liga */
        { no: 135, kod: 'ita.1' },  /* Serie A */
        { no: 78, kod: 'ger.1' },   /* Bundesliga */
        { no: 61, kod: 'fra.1' },   /* Ligue 1 */
        { no: 88, kod: 'ned.1' },   /* Eredivisie */
        { no: 40, kod: 'eng.2' },   /* Championship */
        { no: 2, kod: 'uefa.champions' },  /* Şampiyonlar Ligi */
        { no: 3, kod: 'uefa.europa' },     /* Avrupa Ligi */
        { no: 848, kod: 'uefa.europa.conf' } /* Konferans Ligi */
    ],
    ESPN_ARALIK: 1000,              /* ESPN'e iki istek arası en az (ms); espn.js ve opta.js ortak sıra */
    OPTA_CANLI: 2 * 60000,          /* canlı maçın Opta istatistikleri bu aralıkla */
    OPTA_SON: 10 * 60000,           /* maç bitince bu kadar sonra son kez */
    OZET_R2_ARALIK: 30000,
    PUAN_BEKLE: 5 * 60000,          /* ligde maç bitince puan durumu bu kadar sonra çekilir (puan.js) */
    PUAN_EKSIK: 15 * 60000,         /* puan durumu biten maçı henüz almadıysa bu kadar sonra yeniden (puan.js) */
    PUAN_TUR_ISTEK: 4,              /* puan durumu için turda en fazla bu kadar API isteği (lig başına 2) */          /* Özet R2'ye (ozet/{gün}.json) en fazla bu aralıkla yazılır (değiştiyse); sitede önbellek de 30 sn */
    H2H_TUR_ISTEK: 5,               /* aralarındaki maçlar (karsilasma.js): turda en fazla bu kadar API isteği */
    H2H_TUR_OKUMA: 20,              /* ve bu kadar R2 dosya okuması (dosyası olan ikili için istek atılmaz) */
    H2H_YENILE: 30 * 24 * 3600000,  /* dosyası bundan eskiyse yeniden çekilir */
    EKSIK_BUGUN: 3 * 3600000,       /* eksik oyuncular (eksik.js): bugünün maçlarınınki bu aralıkla */
    EKSIK_DIGER: 12 * 3600000,      /* sonraki günlerin maçlarınınki bu aralıkla */
    EKSIK_TUR_ISTEK: 3,             /* eksik oyuncular için turda en fazla bu kadar istek (istek başına 20 maç) */
    FIKSTUR_BUGUN: 30 * 60000,      /* bugünün fikstürü: 30 dk */
    FIKSTUR_YARIN: 2 * 3600000,     /* yarının fikstürü: 2 saat */
    FIKSTUR_DIGER: 60 * 60000,      /* dünün fikstürü: 1 saat */
    ILERI_GUN: 7,                   /* bugünden sonra kaç günün fikstürü çekilir */
    FIKSTUR_ILERI: 8 * 3600000,     /* yarından sonraki günlerin fikstürü: 8 saat */
    KAPSAM_ARALIK: 24 * 3600000,    /* liglerin veri kapsamı: günde 1 */

    /* ORANLAR (maç öncesi, canlı değil) */
    ORAN_SAATLER: [6, 12],          /* oranlar bu saatlerde (Türkiye saati) güncellenir */
    ORAN_SIRKETLER: [8, 11],        /* oranları alınan 2 şirketin API numarası (sitede adları geçmez) */
    /* Türkiye oranlarına çevirirken eklenen pay: seçenek sayısına göre (2: alt/üst, 3: 1-X-2, çok: skor, İY/MS) */
    ORAN_PAY: { 2: 0.16, 3: 0.15, cok: 0.30 },

    KADRO_ONCESI: 3600,             /* maçtan bu kadar saniye önce kadro aranır */
    KADRO_ARALIK: 300,              /* kadro bu kadar saniyede bir aranır */
    BITIS_SONRASI: 10 * 60,         /* maç bitince bu kadar saniye daha detayı canlıdaki gibi çekilir (geç düşen istatistikler) */
    DUZELTME_SONRA: 2 * 3600,       /* maç bitince bu kadar saniye sonra son kez çekilir */
    DURAK_ARALIK: 10 * 60,          /* duraklatılan maçın (SUSP/INT) ayrıntısı bu kadar saniyede bir çekilir */

    ISTEK_ARALIK: 400,              /* iki API isteği arası en az (ms) */
    YEDEK_HAK: 500,                 /* bu kadar hak kalınca yalnızca canlı skor ve maç sonları */
    SON_HAK: 30,                    /* bu kadar hak kalınca istek atılmaz; */
    KILIT_DENEME: 5 * 60000,        /* yalnızca bu aralıkla bir istek denenir (hak yenilenince devam edilir) */

    /* HIZLI KAYNAK: skoru API'den bu kadar süre farklı kalırsa kaydı silinir (site API skoruna döner) */
    HIZLI_FARK: 2 * 60000
};
