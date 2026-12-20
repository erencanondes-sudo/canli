# Veritabanı

Odalar, bir dosya deposu ve veritabanları var:

- **Odalar (Cloudflare Durable Objects, `oda/` klasörü, Worker adı `canli-oda`):** canlı veri. Gün odası (günün listesi, hızlı kaynak, maçların içeriği ve oranları; Özet değişikliklerini iletir; 3000 bağlantıdan sonra kopyalar) ve mesaj odası (maçın yorumları). Telefon odaya açık bir hatla (WebSocket) bağlanır; oda değişenleri kendisi gönderir. Ayrıntı: aşağıda "Odalar".
- **Cloudflare R2 (kova `canli`):** günün maç listesi, Özet (gzip ile sıkıştırılmış), oranlar ve dünden eski günlerin maç içerikleri, JSON dosyası olarak (arşiv, silinmez). Sunucu yazar (anahtarlar `/etc/canli/anahtar.env`: `R2_ADRES`, `R2_KIMLIK`, `R2_GIZLI`); site Cloudflare Pages'teki okuyucudan (`functions/veri`, kovaya `DEPO` adıyla bağlı) `/veri/gun/{gün}.json`, `/veri/ozet/{gün}.json`, `/veri/oran/{gün}.json`, `/veri/mac/{no}.json`, `/veri/takim.json`, `/veri/lig.json`, `/veri/sezon/…` olarak okur. Önbellek süreleri (telefon / Cloudflare): gün listesi bugün 0 / 0, dün 10 dk / 5 dk, daha eski günler 1 gün / 1 saat, gelecek günler 2 saat / 30 dk; Özet bugün ve dün 30 sn / 30 sn, daha eski günler 1 gün / 1 saat; oranlar 4 saat / 1 saat; maç dosyaları ve lig bilgisi 1 saat; takım adları ve sezon durumu tutulmaz. Cloudflare önbelleği domainde çalışır (her merkezde süresi boyunca R2'den bir kez okunur). Sıkıştırılmış Özet ve oran dosyalarını açıp gönderir (Cloudflare tarayıcıya giderken kendisi sıkıştırır).
- **Cloudflare D1 (veritabanı `canli`):** kullanıcı bilgileri (rumuz, engellenenler, sayaç, şikayetler; aşağıda "Mesajlar").
- **Realtime Database:** artık kullanılmıyor (kuralları her şeyi kapatır).
- **Firestore:** menü oranları, analizler, bildirim kayıtları, sunucu durumu; yönetim sayfasının elle düzeltme kilitleri ve istekleri.

Dokümanları ve odaları sunucu yazar; zil kayıtlarını (bildirim odası) site (kullanıcının cihazı), gün odasındaki hızlı skoru, uyarıyı, durumu ve kırmızı kartı (`h`, `u`, `hd`, `hk`) hızlı kaynak (başka bir bilgisayardaki skor sunucusu, kendi anahtarıyla) yazar. Bir şey değişmediyse yeniden yazılmaz.
Firestore dokümanlarında `guncellendi` alanı son yazma zamanıdır. Büyük dokümanlar (menü oranları, analizler) gzip ile sıkıştırılmış `z` alanında durur; Console'da okunamaz, site açar.

| Yer | Ne var | Kim yazar | Kim okur | Ne zaman değişir | Boyut |
|---|---|---|---|---|---|
| Gün odası `gun/{gün}` (yalnızca dün ve bugün) | Günün maçlarının satırları (`r`, tek satır), canlı maçlarda hızlı kaynağın skoru (`h`), uyarısı (`u`), durumu (`hd`) ve kırmızı kartı (`hk`); Özet değişikliklerini (`o`) saklamadan iletir; maçların içeriği `{ durum, istatistik, kadro, puan, olaylar, oran }` (maç başına, alan alan; aşağıda "Maç içeriği" ve "Oranlar"; gün dünden eski olunca R2'ye taşınır, oda boşaltılır). Ayrıntı: "Odalar" | Sunucu | Canlı Skor: bugün ve dün (bağlanınca liste, sonra değişenler); maç sayfası ve oran sayfası (maçı dinleyince içeriği) | Skor, dakika, durum, olay, hızlı skor değişince; içerik canlı maçta ve bitişten sonraki 10 dk en sık 2 dk'da bir, maç bitince; oranlar günde 2 kez | satır ~40 bayt; içerik maç başına ~2–4 KB |
| Mesaj odası `mac/{maç no}` | Maçın yorumları (aşağıda "Mesajlar") | Telefonlar; sunucu yalnızca "yorum yazılabilir" bilgisini | Yorumlar sekmesi (açılınca) | Yorum yazılınca | yorum başına ~150 bayt |
| R2 `sezon/{lig}-{yıl}.json` | Sezonun bütün maçları `{ "maç no": "gün,lig,hafta,ev,dep,saat,durum,ev gol,dep gol" }` (aşağıda "Sezonlar") | Sunucu | Takım ve lig sayfası (bir kez; 5 dk önbellek) | Günde 1 ve o ligden maç bitince | lig başına ~15–20 KB |
| R2 `sezon/takimlar.json` | Takım dizini `{ takım no: ["lig-yıl", ...] }`: takım hangi sezon dosyalarında (aşağıda "Sezonlar") | Sunucu | Takım sayfası (bir kez; 5 dk önbellek) | Sezon listesinde yeni takım görülünce | ~birkaç KB |
| R2 `sezon/durum.json` | Her sezonun durumu (aşağıda "Sezonlar") | Sunucu | Sen, takım sayfası (bir kez) | Sezon işi ilerledikçe | < 1 KB / sezon |
| R2 `takim/{takım no}-{sezon}.json` | Takımın o sezonki bütün maçları (lig, kupa, Avrupa, millî), maç başına satır: skor, istatistikler, goller, oyuncular (aşağıda "Takım dosyaları") | Sunucu | Başlamamış maçın İstatistik sekmesi (iki takımın dosyası, bir kez; telefonda 1 saat; aşağıda "Maç öncesi"); takım sayfasının Kadro sekmesi (seçili sezonun dosyası, aynı bellekten) | Takımın maçı bitince (son çekişte ve elle düzeltmede yeniden) | sezon başına ~15–30 KB |
| R2 `logo/64-{sürüm}.bin`, `logo/128-{sürüm}.bin` | Bütün takım ve lig logoları (64 / 128 piksel WebP) tek pakette (aşağıda "Logolar") | Sunucu | Site (ilk girişte arkada; sürüm gün odasından `v.logo`) | 3 ayda bir | 64: ~4–6 MB, 128: ~12–15 MB |
| R2 `logo/ek64-{sürüm}.bin`, `logo/ek128-{sürüm}.bin` | Yalnızca o sürümde eklenen ya da değişen logolar | Sunucu | APK (gömülü sürümünden sonrakiler) | 3 ayda bir | ~birkaç yüz KB |
| R2 `logo/kapali.json` | Logosu gösterilmeyen takımlar `{ s: sürüm, t: [takım no] }` (şikâyet) | Sunucu (yönetim sayfasının isteğiyle) | Site (sürüm gün odasından `v.kapali`, değişince) | Kapatılınca / açılınca | birkaç bayt |
| R2 `takim.json` | Bütün takımların adları `{ s: sürüm (zaman, saniye), t: { "takım no": ad } }`. Silinmez | Sunucu | Site (yalnızca sürüm telefondakinden farklıysa; sürüm gün odasından `v.takim`), hızlı kaynak, yönetim sayfası | Yeni takım görülünce | takım başına ~20 bayt |
| R2 `puan/{lig}.json` | Ligin puan durumu `{ g: yazma anı (ms), sezon, cevap: API-Football /standings cevabı olduğu gibi }` (kullanılmayan alanlar da durur: form, ev / deplasman ayrımı, açıklama...); `son5` (her takımın bitmiş son 5 maçı `[rakip, iç saha 1 / deplasman 0, attığı, yediği, başlama (sn), maç no]`, en yeni sonda; Form tablosu: balona dokununca maç açılır, sezon dosyasından); `eksik` (varsa: bitmiş ama API'nin puan durumuna henüz geçmemiş lig maçları `{ takım no: [[maç no, iç saha 1 / 0, attığı, yediği]] }`, site tabloya ekler; varken 15 dk'da bir yeniden çekilir); kupalarda ayrıca `eslesme` (eleme turlarının maçları) ve `t` (takım adları). Aşağıda "Puan durumu" | Sunucu | Maç sayfası açılınca arka planda (Puan sekmesi; telefonda 10 dk, okuyucuda 5 dk önbellek); takım sayfasının Puan Durumu sekmesi açılınca takımın güncel sezondaki liglerininki (aynı bellekten) | Ligde maç bitince 5 dk sonra, ayrıca günde bir | 20 takım ~10–15 KB |
| R2 `bilgi/{gün}.json` | Günün başlamamış maçlarının bilgisi `{ "maç no": [stat, şehir, hakem, aralarındaki maçlar, eksik oyuncular] }` (hakemde ülke yok; aralarındaki maçlar aşağıda "Aralarındaki maçlar"daki `m`; eksikler aşağıda "Muhtemel 11"; sondaki boşlar yazılmaz; gzip ile sıkıştırılmış). Yalnızca bugün ve sonraki günler | Sunucu (gün listesiyle birlikte) | Başlamamış maçın Özet (stat, şehir, hakem), İstatistik (en altta aralarındaki maçlar) ve Kadro sekmesi (muhtemel 11, eksik oyuncular). Bugün: Özet'ten sonra arkada; diğer günler: o gün seçilince (bugün Özet'ten, gelecek günler listeden sonra). Telefonda 12 saat, okuyucuda 10 dk | Fikstür çekilince ya da aralarındaki maçlar gelince, değiştiyse | gün başına ~15–20 KB (sıkıştırılmış) |
| R2 `h2h/{küçük takım no}-{büyük}.json` | İki takımın aralarındaki son 5 maç (aşağıda "Aralarındaki maçlar") | Sunucu | Yalnızca sunucu (yeniden açılınca; site okumaz) | Maç fikstürde ilk görülünce; ikili aralarında oynayınca | ~0,5 KB |
| R2 `lig.json` | Liglerin kadro / istatistik verip vermediği ve güncel sezonu `{ "lig no": [1 / 0, sezon] }` (sezon API'nin güncel sezonu, takım dosyasının adındaki; millî maç organizasyonlarında 0: takım dosyası maçın yılına göre; bilinmiyorsa yalnızca `[1 / 0]`) | Sunucu | Site (açılışta bir kez) | Günde en fazla 1 | < 1 KB |
| Firestore `elle/{maç no}` | Elle düzeltme kilidi `{ s: "2-1", d?: "FT", o?: "[olaylar]", t }`: kilit durdukça maçın skoru (ve durumu, olayları) API'nin yerine geçer, bildirim gitmez. Gün listesini, Özet'i ve maç içeriğini sunucu kilitten yazar; kilit konunca, değişince ve kalkınca maç API'den yeniden çekilir, konunca maçın hızlı kaydı silinir (yönetim sayfası yalnızca kilidi yazar; dün ve sonrası) | Yönetim sayfası | Sunucu (dinler), yönetim sayfası | Düzeltmede | ~40 bayt |
| Firestore `istek/{ad}` | Yönetim sayfasının sunucudan istediği iş `{ tur, mac?, t }`: `yenile_{maç}` maçı API'den yeniden çek, `hizli_sil_{maç}` maçın hızlı kaydını sil, `hizli_sil_hepsi` bütün hızlı kayıtları sil. Sunucu işi yapınca siler (yönetim sayfası bunu bekler) | Yönetim sayfası | Sunucu (dinler) | İstendiğinde | ~50 bayt |
| R2 `gun/{gün}.json` | Günün bütün maçları `{ "maç no": "satır" }` (gün odasındaki satırla aynı). Canlı maçta hızlı kaynağın skoru, durumu ve kırmızı kartı varsa (kilitli değilse) onlar. Arşiv, silinmez | Sunucu | Canlı Skor: dünden eski günler, yarın ve sonrası (bir kez); dün oda bağlanana kadar; gün odasına bağlanılamazsa bugün ve dün de. Açılışta bugünün listesi ve Özet'i gelince dün, yarın ve öbür gün arkada indirilir | Skor ya da durum değişince (hızlı kaynağın golünde de); gelecek günler fikstür çekilince (yarın 2 saatte, sonrakiler 8 saatte bir) | 200 maç ~7,7 KB |
| R2 `oran/{gün}.json` | Bugün ve sonraki 7 günün başlamamış maçlarının bütün oranları `{ "maç no": oranlar }` (aşağıda "Oranlar"; gzip ile sıkıştırılmış) | Sunucu | Gelecek bir gün açılınca listeden sonra arkada (maç sayfası ve oran sayfası); gün değişince sunucu bugününkileri gün odasına yazar | Günde 2 kez | gün başına ~400 KB (sıkıştırılmış ~150–200 KB) |
| R2 `ozet/{gün}.json` | Dün ve bugünün oynanan ve biten maçlarının olayları `{ k, s, m: { "maç no": [olaylar] } }` (gzip ile sıkıştırılmış). `k`, `s`: dosya yazılırken gün odasının kimliği ve sırası (telefon sonrasını odadan ister; eski dosyalarda yok). Arşiv, silinmez | Sunucu | Site: son 7 gün; bugün ve dün listeden sonra (30 sn önbellekli, eksikler gün odasından); yönetim sayfası | Değişince, en sık 30 sn'de bir (`OZET_R2_ARALIK`) | 150 maç ~95 KB (sıkıştırılmış ~10–15 KB) |
| R2 `mac/{maç no}.json` | Maçın içeriği `{ durum, istatistik, kadro, puan, oyuncu, olaylar, oran?, g: yazma anı (ms) }` (oran: gün odasındaki oranlar, varsa). Gün dünden eski olunca gün odasından taşınır. Arşiv, silinmez | Sunucu | Maç sayfası (dünden eski günlerde; dün ve bugün gün odasında içerik yoksa, bir kez) | Gün dünden eski olunca | ~2–4 KB |
| Firestore `maclar/{maç no}` | Eski maç içerikleri (artık yazılmıyor). Yönetim sayfası düzeltmede hâlâ bakar; doküman yoksa o adımı atlar | — | — | — | — |
| Firestore `oran_gun/{gün}` | Bugün ve sonraki 7 günün başlamamış maçlarının menü oranları (`z`, gzip: `{ "maç no": "satır" }`) | Sunucu | Oranlar menüsü (seçili gün, bir kez) | Günde 2 kez, değişince | hafta içi ~1,5–2 KB, hafta sonu ~4–5 KB (sıkıştırılmış) |
| Firestore `oran_lig/{lig no}` | Aynı oranlar, ligin 8 günü | Sunucu | Oranlar menüsü (lig seçilince, bir kez) | Günde 2 kez, değişince | ~0,3–1 KB (sıkıştırılmış) |
| Firestore `oran_mac/{maç no}` | Eski maç oranları (artık yazılmıyor ve okunmuyor, kuralı kaldırıldı; maçın oranları gün odasında ve R2 `oran/{gün}`) | — | — | — | — |
| Firestore `sistem/oran` | Son oran güncellemesi: zaman, istek sayısı, maç sayısı, süre | Sunucu | Sunucu (açılışta), sen | Günde 2 kez | < 1 KB |
| Firestore `analiz_futbol/{maç no}`, `analiz_nba/{maç no}` | Analiz dosyasındaki maçın bütün alanları (sıkıştırılmadan; Firestore liste içinde liste kabul etmediği için öyle olan alanlar, ör. `gecmis`, JSON metni) + `gun` (başlama − 7 saat), `dosya_surum`, `dosya_olusturma`, `yuklendi`. Maç numarası analiz kaynağınınki (API'ninkiyle aynı değil) | Yönetici (bilgisayardaki yonetim.html, e-posta/şifre ile) | Detaylı Analiz'e basınca (bir kez) | Dosya yüklenince | ~2–3 KB |
| Firestore `analiz_gun/{gün}`, `analiz_nba_gun/{gün}` | O günün kartları (`z`, gzip: `{ "maç no": kart }`). Futbol kartı: ts, league, home, away, featured_pick, stars, featured_odd, market, result, lineup_label, corner_chip, card_chip, offside_chip, card_reasons, sub_boxes, prob (`[ev, beraberlik, dep]` %). NBA kartı: ts, league, home, away, featured_pick, stars, featured_odd, market, result, chips, badges, reasons, prob (`[ev, dep]` %) | Yönetici | Analiz sekmesi, seçili gün (bir kez) | Dosya yüklenince | ~4–11 KB (sıkıştırılmış) |
| Firestore `analiz_lig/{lig}`, `analiz_nba_lig/{lig}` | O ligin kartları (lig adındaki `/` yerine `-`) | Yönetici | Analiz sekmesi, lig seçilince (bir kez) | Dosya yüklenince | ~1–2 KB (sıkıştırılmış) |
| Firestore `analiz_dizin/futbol`, `analiz_dizin/nba` | `{ gunler: { gün: sayı }, ligler: { lig: sayı } }` (`z`); futbolda ayrıca `surum` (son yüklemenin anı, saniye; sunucu dinler ve gün odasına `v.analiz` olarak aktarır), `karne` (dosyadaki `basari_karnesi`, futbol ve NBA birlikte) ve `kupon` (kupon günlerinin maç sayıları `{ tarih: [futbol, NBA] }`, AI Kuponu gün düğmelerinde) | Yönetici | Analiz sekmesi açılınca (bir kez) | Dosya yüklenince | < 1 KB |
| Firestore `kupon_gun/{tarih}` | AI Kuponu havuzu, maçın takvim gününe (Türkiye saati) göre, futbol ve NBA birlikte (`z`, gzip: `{ "maç no": { s: "f" \| "n", ts, d: tarih, t: saat, league, home, away, prob, opts: [{ pick, odd, prob, stars, cat, why }] } }`). Analiz dosyasındaki `hazir_tercihler`'den (ya da `opts`); tercihi olmayan maç yazılmaz | Yönetici | AI Kuponu sekmesi, seçili günler (Bugün seçiliyse ertesi gün de), bir kez; telefonda analiz sürümüyle saklanır | Dosya yüklenince | yoğun gün ~35 KB (sıkıştırılmış) |
| Firestore `sistem/durum` | Sunucunun durumu | Sunucu | Yalnızca sen | Dakikada bir | < 1 KB |
| Bildirim odası `bildirim` | Zil kayıtları (cihaz başına `{ token, maclar, kisi?, tur, z, n }`; aşağıda "Zil kayıtları") ve sunucuya giden işler (cihazın son hali, yanıt bildirimi) | Site (`POST /hesap/zil`), mesaj odaları | Yalnızca sunucu (işleri) | Kullanıcı zil açıp kapatınca, giriş / çıkışta | kayıt başına ~300 bayt |

**Gün tanımı (sunucu ve site aynı):** maçın günü = başlama saati − 7 saat (00:00–06:59 başlayan maç önceki günün listesindedir); "bugün" = şu an − 4 saat (gün 04:00'te değişir). 04:00–06:59 başlayan ("sabah") maç kendi takvim gününün listesine de yazılır; site 04:00–07:00 arası önceki günün odasına da bağlı kalır. Canlı skor 12:30–07:00 arası çekilir.

Sunucu dün, bugün ve 7 gün ilerinin listesini yazar (fikstür: bugün 30 dk, dün saatte bir, yarın 2 saatte bir, sonraki günler 8 saatte bir yenilenir). Gün odası yalnızca dün ve bugün için yazılır; gelecek günler yalnızca R2'de. Gün odaları dünden eski olunca boşaltılır; R2'deki günler arşiv olarak kalır.

## Site ne zaman ne okur

| Ne | Bugün ve dün | Diğer geçmiş günler | Yarın ve sonrası |
|---|---|---|---|
| Liste | Gün odası: bağlanınca hepsi (hızlı kaynakla birlikte), sonra değişenler. Odaya bağlanılamazsa R2 `gun` bir kez | R2 `gun` bir kez | R2 `gun` bir kez |
| Özet | Listeden sonra R2 `ozet` (30 sn önbellekli); dosyanın sırasından sonraki değişiklikler gün odasından, sonra değişenler. Odaya bağlanılamazsa yalnızca R2 `ozet` | Son 7 gün: R2 `ozet` bir kez. Daha eskiler okunmaz (maç açılınca olaylar R2 maç dosyasından) | Okunmaz |

- Dün yalnızca seçiliyken ve 04:00–07:00 arası (gece yarısını geçen maçlar) bağlı kalır.
- Uygulama arka plana geçince oda bağlantıları kapanır; öne gelince yeniden bağlanır ve yalnızca kaçırılan değişiklikler gelir.
- İstatistikteki "Kart" sayısı maç içeriğindeki istatistikte sarı + kırmızı karttan.
- Bugün her zaman dinlenir. Dün yalnızca seçiliyken dinlenir (gece yarısını geçen maçlar ve maç sonu düzeltmeleri için).
- Takım adları telefonda saklanır. Sürüm bugünün gün odasından gelir (`v.takim`); telefondakinden farklıysa R2 `takim.json`'un tamamı bir kez iner. Odaya bağlanılamazsa ve telefonda sözlük yoksa dosya yine iner.
- Maç açılınca (dün ve bugün) gün odasının açık bağlantısından maç dinlenir (`{ a: "mac", no }`), maç kapanınca bırakılır. İçeriğin tamamı, sonra yalnızca değişen alanlar gelir. Odada içerik yoksa R2 `mac/{no}.json` okunur. Daha eski günlerde içerik R2 `mac/{no}.json`'dan; gelecek günlerde içerik yok, oranlar günün `oran/{gün}.json` dosyasından. Yorumlar sekmesi açılınca maçın mesaj odasına bağlanılır, maç kapanınca bırakılır.
- Uygulama arka plana geçince bütün dinlemeler durur, oda bağlantıları kapanır.
- Hızlı kaynağın skoru ve uyarısı gün odasından gelir (yalnızca canlı ve kilitli olmayan maçlar).
- Oranlar menüsü açılınca seçili günün `oran_gun` dokümanı, lig seçilince o ligin `oran_lig` dokümanı bir kez okunur. Maçın bütün oranları maç içeriğinin `oran` alanıyla gelir (gün odası ya da R2 maç dosyası), gelecek günlerde günün R2 oran dosyasından; Oranlar menüsünden maçın oran sayfası açılınca da aynı yerden. Okunan menü oran dokümanı 1 saatten eskiyse yeniden okunur.
- Kayıtlı Oranlarım telefonda saklanır (Firestore'a yazılmaz).
- Analiz sekmesi ilk açılınca `analiz_dizin/futbol` ve bugünün `analiz_gun` dokümanı okunur; başka gün seçilince (dün, bugün ve sonraki 3 gün) o günün `analiz_gun`, lig seçilince `analiz_lig`, Detaylı Analiz'e basınca `analiz_futbol/{no}` bir kez okunur. Üstte basketbol seçiliyse aynısı NBA dokümanlarından (`analiz_dizin/nba`, `analiz_nba_gun`, `analiz_nba_lig`, `analiz_nba/{no}`). Başarı Karnesi `analiz_dizin/futbol`'daki `karne`'den. AI Kuponu sekmesi ilk açılınca seçili günlerin `kupon_gun` dokümanları okunur; kupon telefonda kurulur (ek okuma yok), kupondaki maça basınca Detaylı Analiz (`analiz_futbol/{no}` ya da `analiz_nba/{no}`). Analiz sürümü bugünün gün odasından (`v.analiz`) bağlanınca bir kez alınır. Okunan analiz dokümanları telefonda bu sürümle saklanır (gün dokümanları dünden eskiyse silinir); sürüm aynıysa Firestore'dan yeniden okunmaz (geçmiş günler ve 1 günden eski maçlar telefondan silinir).

## Hızlı kaynak (gün odasında `h`, `u`, `hd`, `hk`, `hb`, `hg`, `hu`)

- Canlı maçta iki kaynaktan (API, hızlı) en son değişen skor, durum ve kırmızı kart gösterilir (üçü ayrı ayrı). Açılışta farklıysa hızlı kaynağınki.
- Hızlı durum API'ninkinden farklıysa (örneğin hızlı 2. yarı, API devre arası) dakika, durumun hızlı kaynakta değiştiği andan sayılır. Hızlı "MS" gelince maç biten sayılır. Görünüm aynıdır: İY, UA, PEN, MS, DUR, YRD, ERT, İPT.
- Biten maçta (API'de canlı değil) hızlı kaynağa bakılmaz.
- Penaltı atışlarında (API'de `P` ya da hızlı kaynakta `PENB` / `PEN`) hızlı kaynağın skoru kullanılmaz (site, R2 gün dosyası, gol bildirimi): hızlı kaynak atışları da gole sayıyor. Skor API'nin (uzatmalar dahil, atışlar hariç).
- Canlı maçta hızlı skor API'ninkinden 2 dk farklı kalırsa sunucu o maçın hızlı skorunu ve uyarısını (`h`, `u`) gün odasından siler; durum ya da kırmızı kart 2 dk farklı kalırsa yalnızca o alanı (`hd` ya da `hk`).
- Telefon bildirimi (sunucu) golü ve iptali hangi kaynak önce görürse ondan gönderir, aynı skor için bir kez. Bir kaynağın iptal ettiği golü diğer kaynak 3 dk içinde getirirse (ör. API geç işledi) ne gol ne de iptali yeniden bildirilir; sitede de skor o gole dönmez (Özet'teki olaylar etkilenmez). Kırmızı kart, maç başladı, devre arası ve maç sonu da öyle (hızlı kaynaktan gelen kırmızı kart bildiriminde oyuncu adı yok). Maç başladı hızlı kaynaktan (`1Y`) API maçı başlamamış gösterirken de gider; ikinci yarı başladı yalnızca hızlı kaynaktan (`2Y`).
- Uyarı (`u`) varken (yalnızca top oyundayken) satır hafif kırmızı olur; `"2-2"`de beklenen takımın yanında kırmızı nokta. Uyarı geldikten sonra skor değişirse (hangi kaynaktan olursa) kırmızı kalkar.
- Skor değişince o maçta 1 dk `"k"` uyarısı gösterilmez; `"2-2"` (nokta) gösterilir.
- **Program yazar:** `POST {ODA_ADRES}/hizli/gun/{maçın günü}`, başlıkta `Authorization: Bearer HIZLI_ANAHTAR` (Cloudflare'de canli-oda → Variables and Secrets). Gövde yalnızca değişenler: `{ "h": { "maç no": "2-1" | null }, "u": { "maç no": "2-2" | "k" | null }, "t": 1 }` (`null` = sil, `t` = programın dakikalık çalışıyorum işareti, telefonlara gitmez; `/bak` sayfasında `hizli_son_isaret`). Durum ve kırmızı kart ayrı istekte: `{ "d": { "maç no": "1Y" | "IY" | "2Y" | "UZB" | "UZ1" | "UZIY" | "UZ2" | "PENB" | "PEN" | "MS" | "DUR" | "YARIDA" | "ERT" | "IPTAL" | null }, "k": { "maç no": "0-1" | null } }`; odada `hd` (`["2Y", değiştiği an ms]`, an odanın saatiyle) ve `hk` olarak durur (telefona giden mesajlarda `d` ve `k` başka anlamda). Cevap `{ s, degisen }`. Biçime uymayan istek hiç yazılmaz (400). Bu anahtar yalnızca bunu yazabilir.
- **Devre başlama anı (`b`):** program durumla birlikte (ya da ayrı) `{ "b": { "maç no": başlama anı ms (13 hane) | null } }` gönderir: şu anki devrenin (`d`) başlama anı; devre başında bir kez, 30 sn'den fazla sapınca yeniden. Odada `hb`; telefon dakikayı bundan sayar (devre aynıysa API'nin dakikası yerine), yoksa `hd`'nin anından.
- **Korner (`c`):** program `d`/`k`/`b`/`e` ile aynı istekte `{ "c": { "maç no": "3-2" | null } }` gönderir (ev-dep korner sayısı, her biri 0–99). Odada `hc`; sunucunun korner bildirimi için, sitede İstatistik'teki ve Canlı kartındaki korner (API'ninki büyükse o).
- **Eklenen süre (`e`):** program `d`/`k`/`b` ile aynı istekte `{ "e": { "maç no": 4 | null } }` gönderir: hakemin gösterdiği eklenen süre (tam sayı 1–30; kaynak tek). Oda o anki devrenin (`hd`) bitiş dakikasıyla `hu`'ya yazar: `{ "45": 4, "90": 5 }`. Program devre bitince `null` gönderir ama `hu` silinmez (Özet'te devrenin sonunda "+4 dk uzatma" olarak kalır); devre bilinmiyorsa yazılmaz. Biçime uymazsa isteğin tamamı reddedilir.
- **Gol dakikaları (`hg`):** hızlı skor (`h`) bir takım için artınca oda golün dakikasını o anki devre (`hd`) ve başlama anından (`hb`, yoksa `hd`'nin anı) hesaplayıp `hg`'ye yazar: `[[taraf 0/1, dakika, uzatma | null], ...]` (1. yarıda 47 → `[0, 45, 2]`). Skor düşünce o takımın son golü silinir; skor ilk kez geliyorsa dakika yazılmaz. Telefon Özet'te olayı API'den henüz gelmemiş golü bu dakikayla gösterir.
- **Program okur:** maç listesi R2 `gun/{gün}.json`, takım adları R2 `takim.json` (okuyucudan, yetki gerekmez).
- Sunucu dün ve bugünün gün odasını dinleyerek hızlı skoru, durumu ve kırmızı kartı öğrenir (bildirim, R2 gün dosyası, 2 dk kontrolü); sildiğinde aynı adrese `ODA_ANAHTAR` ile yazar.

---

## Puan durumu

Kod: `sunucu/puan.js`. `ayarlar.js` → `LIGLER`'deki bütün ligler. Her çekişte sezonun maç listesi de çekilir (lig başına 2 istek): `son5` ondan. Kupalarda (API'nin lig türü `Cup`) eleme turları da `eslesme` olarak yazılır: `[maç no, tur kodu, başlama (sn), ev, dep, ev gol, dep gol, durum, ev penaltı, dep penaltı]`; lig / grup aşaması ve ön elemeler yazılmaz; lig / grup aşaması olan kupada o aşamanın ilk maçından önce oynanan eleme turları da (ör. Avrupa kupalarında ağustostaki play-off) yazılmaz, sonrakiler (şubattaki play-off, son 16…) yazılır. Puan durumu da eşleşmesi de yoksa dosya yazılmaz, günde bir yeniden denenir.

- Ligde bir maç bitince `PUAN_BEKLE` (5 dk) sonra çekilir (art arda bitenler tek istek); ayrıca her lig günde bir. Turda en fazla `PUAN_TUR_ISTEK` istek; API hakkı azaldıysa hiç. Sunucu açılınca dosyanın yazma anına bakılır.
- Site (maç sayfası → Puan; maç sayfası açılınca arka planda okunur): `cevap[0].league.standings` (grup başına bir tablo; maçın grubu üstte). Maçın takımları vurgulu; API'nin açıklamasından bölge şeridi. Altında kupa eşleşmeleri tur tur (çift maçta toplam skor, tur atlayan kalın, açılan maçın eşleşmesi vurgulu; oynanan maçın skoru canlı listeden).
- **Canlı:** ligde oynanan maç varsa (ve dosya yazıldığında henüz bitmemiş maç) telefon o anki skoru tabloya ekleyip yeniden sıralar (puan, averaj, atılan gol; ikili averaj bilinmez). Maç bitince sunucunun çektiği gerçek tablo gelir.

---

## ESPN (ikinci kaynak)

`ayarlar.js` → `ESPN_LIGLER`: Süper Lig (`tur.1`), Belçika Pro League (`bel.1`), İskoçya Championship (`sco.2`). Kod: `sunucu/espn.js`. Anahtar gerekmez (ESPN'in herkese açık ama belgelenmemiş adresi).

- **Çekme (canlı saatlerde):** ESPN'i gereken maçı (canlı, 1 dk içinde başlayacak, `BITIS_SONRASI` içinde bitmiş) olan ligin listesi her turda (lig başına 1 istek); eşleşen maçın ayrıntısı (istatistik, olaylar) `DETAY_ARALIK`'ta bir (maç başına 1 istek).
- **Eşleştirme:** aynı lig, başlama saati en fazla 15 dk farklı, iki takım adı da benzer. Eşleşmeyen ESPN maçı sunucu günlüğüne bir kez yazılır (`ESPN: eşleşmeyen maç`).
- **Birleştirme** (gösterilen hal; gün listesi, Özet, maç içeriği, bildirimler bunu kullanır):

| Ne | Kural |
|---|---|
| Skor, kırmızı kart | İki kaynaktan büyük olan (geç gelen kaynak geri götürmez). Bir kaynak kendi değerini düşürürse (VAR) düşüş kabul edilir; öbür kaynağın o eski değere kadar olan değerleri yok sayılır, düşüren kaynak yeniden o değere ulaşınca (yeni gol) kalkar |
| Durum, dakika | ESPN (ESPN 5 dk gelmezse API) |
| Olaylar | Gol, kart, kaçan penaltı ESPN'den; API aynı olayı (aynı taraf, tür, en fazla 3 dk fark) verince oyuncu adı, asist, ikinci sarıdan kırmızı API'den. API'nin karşılığı olmayan golü / kartı 2 dk beklenir, skor / kırmızı sayısı izin veriyorsa eklenir. Değişiklik ve VAR API'den |
| İstatistik | Sayılar (isabetli / toplam / engellenen şut, faul, korner, ofsayt, kartlar, kurtarış, pas, isabetli pas) büyük olan; topla oynama ESPN (tazeyse); isabetsiz şut ve pas isabeti bunlardan hesaplanır; ceza sahası içi / dışı şut, xG, önlenen gol, serbest vuruş API |
| Kadro | API |

- Elle düzeltme kilidi olan maçta ESPN kullanılmaz.
- **İstek sırası:** ESPN'e giden bütün istekler (bu bölüm ve aşağıdaki Opta) tek sıradan, iki istek arası en az `ESPN_ARALIK` (1 sn). Öncelik: canlı skor (espn.js), Opta canlı / yeni biten, Opta geçmiş maçlar.

### Opta istatistikleri (ESPN)

`ayarlar.js` → `OPTA_LIGLER`: Premier League, La Liga, Serie A, Bundesliga, Ligue 1, Eredivisie, Championship, Şampiyonlar Ligi, Avrupa Ligi, Konferans Ligi. Kod: `sunucu/opta.js`. ESPN'in takım ayrıntısından (`sports.core.api.espn.com/.../competitors/{takım}/statistics`, maç başına 2 istek): ceza sahasında topla buluşma (`touchesInOppBox`), kaçırılan büyük şans (`bigChanceMissed`), direkten dönen top (`hitWoodwork`). Maç içeriğinin istatistiğinde 19–21. sıra (iki takımın API istatistiği de varsa); takım dosyasına istatistikle (`i`) geçer. Süper Lig, İskoçya, Belçika'da ESPN bunları vermiyor.

- **Canlı:** canlı maçta `OPTA_CANLI`'da (2 dk) bir; maç bitince `OPTA_SON` (10 dk) sonra son kez (sunucu açılınca bitmiş görülen dün / bugün maçında da bir kez). ESPN'in maçı, o günün ESPN listesinden (lig ve gün başına 1 istek) espn.js'teki gibi eşleştirilir. Değer değişince maç içeriği (ve bitmiş maçta takım dosyası) yeniden yazılır.
- **Geçmiş maçlar:** sunucu her açılışta bir kez, sıra boşken: ligin bu sezon biten (dünden eski) maçlarından R2 `mac/{no}.json` içeriğinde bu sayılar olmayanlar (en yeniden eskiye); içerik ve iki takımın dosyasındaki satırın `i`'si güncellenir. Bitince yalnızca R2 okuması kalır (istek yok).
- **Saklanan:** yalnızca maç içeriğindeki ve takım dosyasındaki 3 sayı. Eşleştirme (maç no → ESPN maç / takım no) ve son değerler yalnızca sunucunun belleğinde, dünden eski maçlar unutulur.

---

## Sezonlar

Depodaki `sezonlar.txt`'de yazan lig sezonlarının bütün maçları ve oynanmış maçların içeriği R2'ye kaydedilir (`sunucu/sezon.js`). Satır biçimi: `203 2026-2027 Süper Lig` (lig no, sezon, açıklama; tek yıllık sezon `2026`) ya da sezon yerine `güncel` (`88 güncel Eredivisie`): ligin API'deki güncel sezonu (sunucu ligleri günde bir kontrol ederken öğrenir; adı başlangıç ve bitiş yılı farklıysa `2026-2027`, değilse `2026`); yeni sezon başlayınca o da eklenir, eskisi takipte kalır (bitince `tamam`). Sunucu dosyayı yalnızca açılırken okur: satır ekleyince `cd /opt/canli && sudo git pull && sudo systemctl restart canli`. Satır silinince kaydedilmiş dosyalar silinmez.

- Sunucu her turda en fazla `SEZON_TUR_ISTEK` (ayarlar.js) API isteğiyle çalışır; API hakkı azalınca durur. Önce sezonun maç listesi (1 istek), sonra oynanmış maçların içeriği 20'şerli gruplar halinde (`mac/{no}.json`, canlı maçlarla aynı biçim).
- Sezonlar dosyadaki sırayla işlenir; yeni satırlar sona eklenir. Bitmiş sezon (ve bitiş yılı geçmişte kalan sezon, ör. 2000-2001) bir kez doldurulur (`tamam`), bir daha dokunulmaz. Devam eden sezonun listesi günde bir yenilenir, yeni biten maçların içeriği çekilir; canlı takip edilen maç bitince satırı sezon dosyasında hemen güncellenir.
- Sezon listelerinde görülen takımlar (artık ligde olmayanlar dahil) takım adları dosyasına eklenir.
- `sezon/durum.json` (tarayıcıda `https://deneme.co.uk/veri/sezon/durum.json`): her sezon için `durum` (`bekliyor`, `dolduruluyor`, `devam ediyor`, `tamam`), `mac` (sezondaki maç), `biten`, `icerik_yazilan`, `icerigi_eksik` (API'nin istatistik, kadro ve olay vermediği maç), `son_liste`, `hata`.
- `sezon/ic/{lig}-{yıl}.json`: içeriği yazılmış maçların numaraları (sunucu yeniden açılınca kaldığı yerden sürsün diye; okuyucudan okunmaz).
- `sezon/takimlar.json`: her takımın bulunduğu sezon dosyaları (sezon listesi her çekildiğinde eklenir; silinmez).
- Takım ve lig sayfasında üstte sezon menüsü (kaydedilmiş sezonlar, en yenisi seçili). Takım sayfası (maç sayfasındaki takım adına basınca): seçilen sezonda takımın kaydedilmiş bütün turnuvaları, lig adı başlığıyla; sıra: önce lig, sonra Avrupa kupaları (2, 3, 848), sonra kupalar (adında Kupa / Cup / Pokal / Shield geçen).
- Lig sayfası (ana listede lig başlığına, maç sayfasında lig satırına basınca): seçilen sezonun dosyasından hafta hafta (oklar ve açılır liste); açılışta bugüne en yakın maçın haftası.
- Takım sayfasında en yeni sezon seçiliyken en üstteki lig başlığında sağa yaslı teknik direktör: ek dosya okunmaz; telefonda zaten olan veriden, takım dosyasının (bu sezon, maç açılınca inmişse) en yeni kadrolu satırı, yoksa açık maç sayfasındaki maçın kadrosu. İkisi de yoksa (ör. puan tablosundan açılınca) gösterilmez.
- Takım ve lig sayfası, maça basınca açılan maç sayfası üst üste yeni sayfa olarak açılır; mavi top ve geri tuşu yalnızca en üsttekini kapatır. Maç içeriği gün odasından / R2 maç dosyasından gelir.

## Takım dosyaları

`takim/{takım no}-{sezon}.json` (sunucu/takim.js). Kulüplerde sezon API'nin sezon numarası (2026 = 2026-27; takvim yılıyla oynayan liglerde 2026 yılı); millî takımlarda (millî maç organizasyonları) maçın takvim yılı. Takımın bizim liglerimizdeki bütün maçları; bizde olmayan organizasyonların maçları yok.

- Maç bitince iki takımın dosyası güncellenir (bitiş sonrası çekişlerde, 2 saat sonraki son çekişte, elle düzeltmede ve sezon işinin sonradan çektiği maçlarda yeniden; satır değişmediyse yazılmaz). Ertelenen, iptal edilen maç yazılmaz.
- Başlangıç: sezon kaydı yapılan liglerin devam eden sezonlarının lig maçları R2'deki maç içeriklerinden bir kez doldurulur (API isteği yok); doldurulan sezonlar `takim/doldurulan2.json` (kadro alanı `k` eklenince baştan dolduruldu). Diğer maçlar (kupa, Avrupa, diğer ligler) 30 Kasım 2026'dan itibaren.
- Alt liglerde API istatistik vermediği için `i` yok; kadro yoksa oyuncu dakikaları 0.

**Maç öncesi (site):** başlamamış maç açılınca İstatistik sekmesinde iki takımın dosyası okunur (sezon `lig.json`'dan; millî maçlarda maçın yılı). Yalnızca maçın ligindeki (kupada o kupadaki, Avrupa kupaları da ayrı turnuva) maçlar sayılır, az olsa da. Üstte Genel (iki takımın bütün maçları) | İç / Dış (ev sahibinin iç saha, deplasmanın dış saha maçları); 8 kart: MS ve İY G / B / M, KG Var / Yok, 2,5 Üst / Alt ve gol ortalaması, kazanma farkı (1 · 2 · 3+), korner, kart (sarı + kırmızı), ofsayt (yaptığı, rakibinki, toplam ortalama; bilgisi hiç olmayan kart gösterilmez). En altta aralarındaki son maçlar. Skor uzatmalar dahil, penaltı atışları hariç (penaltıyla biten maç beraberlik). Hesap telefonda.

Dosya: `{ t: takım no, m: { "maç no": satır } }`. Satır takımın gözünden (biz / rakip); sondaki boş alanlar yazılmaz:

| Alan | Ne |
|---|---|
| `g`, `z` | Maçın günü (gün listesindeki gibi) ve başlama saati ("2030") |
| `l`, `h` | Lig (organizasyon) no ve hafta / tur kodu (canlı skor satırındaki gibi) |
| `r`, `y` | Rakip takım no; 0 iç saha, 1 deplasman |
| `s`, `iy` | Skor [biz, rakip] (uzatmalar dahil, penaltı atışları hariç) ve ilk yarı skoru |
| `d` | Yalnızca uzatmalı (`AET`) ya da penaltılarla (`PEN`) biten maçta |
| `i` | İstatistikler [biz, rakip], maç içeriğindeki sırayla ("Maç içeriği" → istatistik) |
| `gl` | Bizim goller [dakika, uzatma, golcü, asist, tür]; tür `p` penaltı, `kk` rakibin kendi kalesine (golcü rakip oyuncu, asist yok). VAR ile iptal edilenler yok |
| `rg` | Rakibin golleri [dakika, uzatma, tür] (isimsiz) |
| `kp` | Kaçan penaltılar [dakika, uzatma, taraf (0 biz, 1 rakip), oyuncu (yalnızca bizimkiler)]; penaltı atışları hariç |
| `kr` | Kırmızı kartlar (ikinci sarıdan dahil) [dakika, uzatma, taraf, oyuncu (yalnızca bizimkiler)] |
| `k` | Bizim kadro `[diziliş, [ilk 11: [forma, ad, mevki, yer]], [yedekler: [forma, ad, mevki]], teknik direktör]` (kadrosu olan maçta; biçim "Kadro"daki gibi; teknik direktör yoksa yazılmaz, 19 Aralık 2026'dan önce yazılan satırlarda yok). Muhtemel 11 ve takım sayfasındaki teknik direktör bundan |
| `o` | Bizim oyuncular `{ ad: [dakika, gol, asist, sarı, kırmızı] }` (oynayanlar ve kart görenler). Dakika maç içeriğindeki oyuncu istatistiğinden; yoksa kadro ve oyuncu değişikliklerinden (ilk 11 çıkana kadar, yedek girdiği dakikadan, kırmızı kartla çıkan o dakikaya kadar; maç 90, uzatmalı 120 sayılır) |

## Aralarındaki maçlar

`h2h/{küçük takım no}-{büyük}.json` (sunucu/karsilasma.js): `{ g: yazma anı (ms), m: [[başlama (sn), lig no, lig adı (API'nin), ev, dep, ev gol, dep gol, durum, maç no], ...] }`, yalnızca bitmiş maçlar, en yeni önce, en fazla 5; durum yalnızca uzatmada (`AET`) ya da penaltılarla (`PEN`) bitende, yoksa `""`. Maç numarası olmayan eski dosya yeniden çekilir (site satıra dokununca maçı açar; R2'de `mac/{no}` yoksa sekmelerde "Bu maçın ayrıntısı yok"). API'nin verdiği bütün turnuvalar (hazırlık maçları da).

- Fikstürde (bugün ve sonraki 7 gün) başlamamış maç ilk görülünce ikilinin dosyasına bakılır; yoksa ya da `H2H_YENILE`'den (30 gün) eskiyse API'den çekilir (1 istek). Yakın günler önce.
- İkili aralarında oynayınca (sonraki maçları fikstürdeyse) yeniden çekilir.
- Her turda en fazla `H2H_TUR_ISTEK` istek ve `H2H_TUR_OKUMA` dosya okuması; API hakkı azaldıysa hiç.
- Sunucu listeyi bellekte tutar ve günün maç bilgisi dosyasına (`bilgi/{gün}.json`, 4. alan) yazar. Site oradan okur: başlamamış maçın İstatistik sekmesinin en altında (takımların o turnuvada maçı olmasa da). Bilgi yoksa gösterilmez. Bizim liglerde lig adı sitedeki Türkçe ad, diğerlerinde API'nin adı.

## Muhtemel 11

Telefon hesaplar (index.html → predictLineup); sunucu yalnızca eksik oyuncuları yazar (sunucu/eksik.js).

- **Eksik oyuncular:** günün maç bilgisi dosyasının (`bilgi/{gün}.json`) 5. alanı `[ev, dep]`, oyuncu `[ad, "e" oynamayacak | "s" şüpheli, neden (API'nin, İngilizce)]`. Bugün ve sonraki günlerin başlamamış maçları, kadro veren ligler. Maç başlayınca da (sunucunun belleğinde varsa) dosyada yalnızca bu alan kalır: `["", "", "", "", eksikler]`; site Kadro'da yedeklerin altında gösterir. Sunucu maç başladıktan sonra yeniden başlarsa o maçın eksikleri yazılmaz. API-Football `/injuries?ids=` (20 maç bir istekte): bugünün maçları `EKSIK_BUGUN`'de (3 saat), diğerleri `EKSIK_DIGER`'de (12 saat) bir; turda en fazla `EKSIK_TUR_ISTEK` istek, API hakkı azaldıysa hiç. Eksik bilgisi her ligde yok.
- **Tahmin (telefon):** maç açılınca inen iki takım dosyasından (bu sezon; son lig maçı yoksa geçen sezon): takımın son lig maçının (kupa olmayan turnuva: Avrupa kupaları ve adında Kupa / Cup / Pokal / Shield geçenler kupa; millî takımlarda son maç) `k` alanı. Oynamayacak eksikler ve o maçta kırmızı kart görenler çıkarılır; yerine o maçın yedeklerinden aynı mevkide (yoksa kaleci dışında herhangi) bu sezon en çok dakika almış oyuncu, çıkanın sahadaki yerine.
- **Site (Kadro sekmesi, yalnızca başlamamış maç):** resmi kadro yoksa muhtemel 11 her zamanki kadro görünümüyle (teknik direktör son lig maçındaki), üstünde "tahmini" açıklaması (kupa maçında "rotasyon olabilir"); sahanın altında eksik ve cezalılar (yedekler gibi iki sütun; neden kısa: Kart / Sakatlık / Diğer, şüpheliyse Şüpheli; eksiği olmayan takımda "–"), onun altında yedekler (son lig maçının yedekleri: ilk 11'e girenler ve eksikler hariç). Resmi kadro gelince o gösterilir, eksikler kalır. Maç başlayınca her zamanki kadro.
- Adlar kadro ve eksik listesinde aynı biçimde (bicim.js → ad) eşleştirilir; nadiren eşleşmeyen oyuncu tahminde kalabilir.

## Logolar

Sunucu (sunucu/logo.js) takım adları dosyasındaki (`takim.json`) bütün takımların ve bizim liglerin logolarını API-Football'un resim adresinden (API hakkından düşmez) yavaşça indirir (~15–20 dk, canlı skor işini bekletmez), etrafındaki boş (saydam ya da düz renk) kenarı kırpıp 64 ve 128 piksel kare WebP'ye çevirir (her yanda %4 boşluk; logolar kutuyu aynı oranda doldursun), iki paket yazar. Paket hiç yoksa sunucu açılınca, işleme biçimi değiştiyse (`i`, logo.js → ISLEM) hemen, sonra 3 ayda bir yeniden hazırlanır (yeni takımlar, değişen logolar). İndirilemeyen logo önceki paketteki haliyle kalır. `logo/dizin.json`: `{ s: sürüm, z: hazırlandığı an, i: işleme sürümü, l: { "t645": { h: özet, v: eklendiği/değiştiği sürüm } } }` (yalnızca sunucu okur).

- Paket biçimi: 4 bayt (büyük sonlu) başlık uzunluğu, başlık JSON `{ "t645": [konum, uzunluk], "l203": [...] }` (`t` takım, `l` lig; konum logoların başladığı yerden), ardından logolar arka arkaya.
- Sürümler gün odasının `v` alanında: `logo` (paket sürümü), `kapali` (kapalı liste sürümü). Telefon her bağlanışta gelen listeyle bakar, değiştiyse indirir; ayrı istek yok.
- Kapatma (şikâyet): yönetim sayfası Firestore `istek/logo_kapat_{takım}` ya da `istek/logo_ac_{takım}` yazar `{ tur, takim, t }`; sunucu `logo/kapali.json`'u yazar (sürüm ilerler), sonraki pakete o takımın logosunu koymaz. Telefon listedeki takımda logo göstermez (APK'da gömülü olsa da).
- Okuyucu: paketler 1 yıl / 30 gün önbellekte (sürümlü, değişmez), kapalı liste önbelleksiz.

## Odalar

Cloudflare Durable Objects; kodu `oda/src/index.js`, Cloudflare'de `canli-oda` Worker'ı (GitHub'daki `oda/` klasöründen kendisi yüklenir). Her oda kendi küçük deposunu tutar; kimse bağlı değilken uyur. Odalar Doğu Avrupa'da kurulur (`eeur`, Türkiye'ye en yakın bölge); `/bak` sayfasındaki `konum` odanın bulunduğu merkezdir (ör. `WAW` Varşova).

- **Telefon bağlanır:** `wss://{site}/oda/gun/{gün}` (kopyaya: `?kopya=n`), `wss://{site}/oda/mac/{no}` (mesaj odası). `deneme.co.uk`'te `/oda/*` ve `/hesap/*` doğrudan Worker'a gider (canli-oda → Domains → Route); `pages.dev` adresinde Cloudflare Pages'teki geçit (`functions/oda`, Worker'a `ODA` adıyla bağlı) iletir.
- **Sunucu yazar:** `POST {ODA_ADRES}/yaz/gun/{gün}` (liste, Özet, maç içerikleri ve oranları), `POST {ODA_ADRES}/yaz/mac/{no}` (yalnızca "yorum yazılabilir"); gün odasının boşaltılması `DELETE /yaz/gun/{gün}` ile; gün eskiyince bütün maç içerikleri `GET /yaz/gun/{gün}?tum=1`. Hızlı kaynak: `POST {ODA_ADRES}/hizli/gun/{gün}` (yukarıda "Hızlı kaynak"). Anahtarlar `/etc/canli/anahtar.env`: `ODA_ADRES` (Worker'ın adresi), `ODA_ANAHTAR` (Cloudflare'de aynı anahtar: canli-oda → Settings → Variables and Secrets).
- **Sen bakarsın:** tarayıcıda `{ODA_ADRES}/bak/gun/2026-11-09?anahtar={ODA_ANAHTAR}` (kopyaya `&kopya=1`) ya da `/bak/mac/{no}?anahtar=...`. Odanın şu anki hali, sıra numarası, bağlı telefon sayısı, (ana gün odasında) çalışan kopyalar ve son 20 değişiklik görünür.
- **Sıra numarası:** odadaki her değişiklik 1 artar. Telefon yeniden bağlanırken son aldığı numarayı ve odanın kimliğini gönderir; oda yalnızca kaçırılanları yollar. Gün odasında kaçırılan 100'den fazlaysa (ya da günlükte yoksa) listeyi baştan gönderir, telefon Özet'i R2'den yeniden okur. Gün odası son 300 değişikliği saklar, bellekte de.
- **Yoklama:** telefon 45 sn'de bir `p` gönderir, oda uyanmadan `o` cevabı gider (mobil ağlar boştaki bağlantıyı kesmesin).

### Gün odası `gun/{gün}`

| Alan | Ne |
|---|---|
| `r` | `{ "maç no": "satır" }` (aşağıda "Canlı skor satırı"). API'nin skoru. Odada tek satır |
| `o` | Yalnızca değişikliklerde: olayları değişen maçlar `{ "maç no": [olaylar] \| null }` (Özet). Oda saklamaz; Özet'in tamamı R2 `ozet/{gün}.json` |
| `h` | `{ "maç no": "2-1" }` hızlı kaynağın skoru (programın yazdığı gibi; kilitli maçta sunucu siler) |
| `u` | `{ "maç no": "2-2" / "k" }` hızlı kaynağın uyarısı |
| `hd` | `{ "maç no": ["2Y", değiştiği an (ms)] }` hızlı kaynağın durumu (programın gönderdiği `d`) |
| `hk` | `{ "maç no": "0-1" }` hızlı kaynağın kırmızı kart sayısı (programın gönderdiği `k`) |
| `v` | Sürümler `{ takim, analiz }`: takım adları (R2 `takim.json`) ve analiz dosyası (Firestore `analiz_dizin/futbol` → `surum`) |
| `m` | Yalnızca sunucunun yazmasında: maçların içeriği `{ "maç no": { d?: içerik, oran?: oranlar } \| null }` (null: içerik silinir). Odada maç başına alan alan saklanır; içerik yazılınca içerikte olmayan alanlar silinir (oran hariç) |

`r`, `v`'yi sunucu her seferinde o günün **tam hali** olarak gönderir (yalnızca son gönderilenden farklı alanlar). Oda kendi haliyle karşılaştırır, yalnızca değişenleri saklar ve telefonlara iletir. `o`'yu sunucu yalnızca değişen maçlar olarak gönderir (gönderemezse bir sonrakinde hepsini). `h`, `u`, `hd`, `hk`'yi hızlı kaynak yalnızca değişenler olarak yazar. Liste, hızlı kaynak ve sürümler odanın belleğinde hazır durur (oda uyanınca bir kez okunur).

Telefona giden mesajlar:

| Mesaj | Ne zaman |
|---|---|
| `{ t: "l", k, s, z, r, h, u, hd, hk, v }` | İlk bağlanışta (ya da kaçırılanlar saklanandan eskiyse): liste, hızlı kaynak, sürümler |
| `{ t: "oz", s, o }` | Telefonun `{ a: "oz", s }` isteğine (R2 Özet dosyasını okuyunca, dosyanın `s`'i): o sıradan sonraki Özet değişiklikleri birleşik. `o: null`: günlükte yok (telefon dosyayla yetinir) |
| `{ t: "h", k, s, z, n }` | Yeniden bağlanışta: ardından kaçırılan `n` değişiklik gelir |
| `{ t: "d", s, r?, o?, h?, u?, hd?, hk?, v? }` | Değişiklik: yalnızca değişenler, `null` = silindi |
| `{ t: "mm", no, g, d }` | Telefonun `{ a: "mac", no }` isteğine (maç sayfası ya da oran sayfası açılınca): maçın içeriğinin tamamı, `g` son değişme anı (ms) |
| `{ t: "mp", no, g, d }` | Maçın içeriğinde yalnızca değişen alanlar (`null` = silindi); yalnızca o maçı dinleyenlere |
| `{ t: "my", no }` | Maçın içeriği odada yok (telefon R2 `mac/{no}.json`'a bakar) |
| `{ t: "dolu", kopya }` | Oda dolu: telefon bu kopyaya bağlanır |

`k` odanın kimliği, `s` sıra numarası, `z` sunucu saati (ms; dakika telefonun saati yanlış olsa da doğru hesaplansın diye). Telefon `{ a: "birak", no }` ile maçı bırakır; bir bağlantı aynı anda en fazla 3 maçı dinler. Dinlenen maçlar bağlantının üstünde not edilir (oda uyuyup uyanınca da bilinir); telefon yeniden bağlanınca yeniden ister.

Maçın içeriği dün de odada kalır (maç sonu düzeltmeleri de odaya). Gün dünden eski olunca sunucu odadaki bütün içerikleri (oranlarla) `GET /yaz/gun/{gün}?tum=1` ile okuyup R2'ye `mac/{no}.json` olarak yazar ve odayı boşaltır (bir dosya yazılamazsa boşaltmaz, sonraki turda yeniden dener). Sabah maçı (04:00–07:00) iki günün listesindeyse içeriği iki günün odasına da yazılır. Oranları sunucu günde 2 kez ayrı yazar (yalnızca bugünün odasına; gün değişince yeni günün oranları R2 `oran/{gün}.json`'dan odaya); içerik yazılırken oran alanı silinmez.

**Kopyalar:** bir gün odasında 3000 bağlantı olunca yeni gelen telefona `{ t: "dolu", kopya: 1 }` gider, telefon `?kopya=1` ile kopyaya bağlanır; o da dolarsa 2. kopyaya… (en fazla 9 kopya; sınır `oda/src/index.js` → `KOPYA_SINIR`). Telefon her yeni bağlanışta önce ana odayı dener. Sunucu ve hızlı kaynak yalnızca ana odaya yazar; ana oda listedeki her değişikliği ve maç içeriklerini çalışan kopyalara iletir. Kopya ilk bağlantıda ana odadan her şeyi alır (kimliği ve sırası ana odanınkiyle aynı; telefon kopyalar arasında geçse de yalnızca kaçırılanlar gelir). Kopyanın sırası eksik kalırsa ana oda her şeyi yeniden gönderir. Kopya 10 dakika bağlantısız kalınca ana odadan ayrılır ve kendini boşaltır. Sunucunun dinleme bağlantısı (anahtarla) sınıra takılmaz.

### Mesaj odası `mac/{maç no}`

Maçın yorumları (aşağıda "Mesajlar"). Bağlanınca `{ t: "a" }` gider; telefon yorumları ister. Adresi eski maç odasıyla aynı (yorumlar korunur); eski içerik tablosu oda ilk uyanışında silinir.

## Canlı skor satırı

Örnek: `"203,9,994,6343,2030,2H3725,2,1,,1"`. Gün Türkiye saatine göredir. Anahtar API-Football'un maç numarasıdır.

Virgülle ayrılmış metin. Sondaki boş alanlar yazılmaz (başlamamış maçta skor yok).

| Sıra | Ne | Örnek |
|---|---|---|
| 1 | Lig no | 203 |
| 2 | Hafta (aşağıda) | 9 |
| 3 | Ev sahibi takım no | 994 |
| 4 | Deplasman takım no | 6343 |
| 5 | Başlama saati (Türkiye saati). Sonunda `+` varsa maç listenin gününden sonraki takvim gününde başlıyor (00:00–06:59) | 2030 (20:30), 0500+ |
| 6 | Durum (aşağıda) | 67 |
| 7 | Ev sahibi gol | 2 |
| 8 | Deplasman gol | 1 |
| 9 | Ev sahibinin kırmızı kartı (yoksa boş) | |
| 10 | Deplasmanın kırmızı kartı (yoksa boş) | 1 |
| 11–22 | Yalnızca canlı maçta, istatistiği varsa (kadro / istatistik veren ligler; 2 dk'da bir güncellenir): topla oynama, şut, isabetli şut, korner, sarı kart, ofsayt; her biri ev, dep (bilinmeyen boş). Sitede "Canlı" seçiliyken maç kartının altındaki istatistik | 54,46,7,4,3,1,4,2,1,0,2,1 |

Kırmızı kart sayısı maçın olaylarından (kırmızı ve ikinci sarıdan kırmızı); olayları bilinmeyen maçta boş. Sezon dosyalarındaki satırlarda yok.

**Hafta:** ligde sayı (`9`). Kupada: `3T` 3. tur, `S16` son 16, `S32`, `S64`, `CF` çeyrek final, `YF` yarı final, `F` final, `G` grup aşaması, `PO` play-off. Bilinmeyen tur API'nin yazdığı gibi.

**Durum:** boş = başlamadı; oynanan devrede devre kodu + devrenin başladığı an, planlanan başlama saatinden kaç saniye sonra (`1H-30`, `2H3725`, `ET6400`; dakika yazılmaz, site sunucu saatiyle hesaplar, 45'ten sonra `45+N`); diğerlerinde aşağıdaki kodlar. Devre değişince ve API'nin dakikası 2 dk'dan fazla saparsa bir kez yazılır.

### Durumlar

| Kod | Anlamı |
|---|---|
| TBD | Saati belli değil |
| 1H, 2H, ET | 1. yarı, 2. yarı, uzatma (devre başlangıcı bilinmiyorsa yalnız kod) |
| HT | Devre arası |
| BT, P | Uzatma arası, penaltılar |
| SUSP, INT | Askıya alındı, durduruldu |
| FT | Bitti |
| AET, PEN | Uzatmada bitti, penaltılarla bitti |
| PST, CANC, ABD | Ertelendi, iptal, yarıda kaldı |
| AWD, WO | Hükmen |

**Tarihi değişen maç:** Günün fikstürü yenilenirken (bugün 30 dk'da bir) o tarihte olup artık gelmeyen başlamamış maçlar numarasıyla API'den sorulur (20 maça 1 istek). Tarihi değiştiyse maç eski gününde `PST` (API iptal / yarıda / hükmen dediyse o) olarak kalır, yeni tarihinde normal listelenir. Eski gündeki satır sunucunun belleğinde (`ertelenen`, 10 gün); sunucu yeniden açılınca kalkar.

## Özet (gün odası `o`, R2 `ozet/{gün}.json`)

`{ "maç no": [olaylar], … }` (R2 dosyasında `m` alanında). Yalnızca oynanan ve biten maçlar. Olayı olmayan maçta `[]`.

Sitedeki Özet sekmesi şimdilik yalnızca gol ve kartları gösterir; değişiklik, VAR, asist ve kaçan penaltı da yazılır.

### Olay

```
[dakika, uzatma, taraf, tür, ayrıntı, oyuncu, ikinci oyuncu, kart nedeni]
```

Sondaki boş (`null`) alanlar yazılmaz.

| Sıra | Ne |
|---|---|
| 0 | Dakika |
| 1 | Uzatma dakikası (45+2 → 45, 2) |
| 2 | Taraf: 0 ev sahibi, 1 deplasman |
| 3 | Tür: `g` gol, `k` kart, `d` oyuncu değişikliği, `v` VAR |
| 4 | Ayrıntı (aşağıda) |
| 5 | Oyuncu. Değişiklikte **çıkan** oyuncu |
| 6 | Golde asist yapan, değişiklikte **giren** oyuncu |
| 7 | Kartta neden (varsa; 20 Aralık 2026'dan önceki olaylarda yok): `f` faul, `tf` taktik faul, `gf` gol fırsatını engelleme, `sh` şiddetli hareket, `to` tehlikeli oyun, `e` elle oynama, `i` itiraz, `z` zaman geçirme, `r` rol yapma, `s` sportmenliğe aykırı hareket, `tu` rakibi tutma, `c` çelme, `sv` aşırı sevinç. API'nin `comments` alanından, ESPN'de kart yazısındaki "for …" kısmından (`bicim.js` → `KART_NEDENI`); listede olmayan neden yazılmaz. Sitede Özet'te adın yanında |

| Ayrıntı | Anlamı |
|---|---|
| `n` | Normal gol |
| `p` | Penaltı golü |
| `kk` | Kendi kalesine |
| `kp` | Kaçan penaltı (**gol sayılmaz**) |
| `s` | Sarı kart |
| `k` | Kırmızı kart |
| `sk` | İkinci sarıdan kırmızı |
| başka metin | VAR kararı, API'nin yazdığı gibi (ör. "Goal cancelled": gol iptal) |

---

## Maç içeriği (gün odası, R2 `mac/{maç no}.json`)

Kadro ve istatistik veren liglerde maç öncesi ve canlıyken maçın gün odasına; bütün liglerde maç bitince (olaylarla) ve bitişten 2 saat sonraki son çekişte yazılır. Gün dünden eski olunca R2'ye taşınır ve oda boşaltılır.

| Alan | Açıklama |
|---|---|
| `durum` | Maçın durumu |
| `istatistik` | `[[ev sahibi 19 değer], [deplasman 19 değer]]` (Opta liglerinde 22). Henüz yoksa `null` |
| `kadro` | `[ev sahibi kadrosu, deplasman kadrosu]`. Henüz açıklanmadıysa `null` |
| `puan` | Oyuncu puanları `[{ "oyuncu adı": 7.3, … }, { … }]` (ev sahibi, deplasman; maç sırasında da değişir). API vermiyorsa `null` |
| `oyuncu` | Oyuncu istatistikleri `[{ "oyuncu adı": [değerler] }, { … }]` (ev sahibi, deplasman; yalnızca oynayan oyuncular; maç sırasında da değişir). Değerlerin sırası aşağıda "Oyuncu istatistiği sırası"; boş değer 0, sondaki 0'lar yazılmaz. API vermiyorsa `null`. Site: kadroda oyuncuya basınca açılan kart |
| `olaylar` | Yalnızca maç bitince: maçın bütün olayları (Özet'teki biçimde) |
| `oran` | Maçın oranları (aşağıda "Oranlar"); yoksa alan yok |
| `momentum` | Canlı izlenen maçta `[[dakika, uzatma dakikası, ev − dep baskı puanı], ...]`, her API ayrıntısında (2 dk) bir parça; istatistik artışından hesaplanır (`sunucu/index.js` → `momentumAdim`: şut, korner, ofsayt, isabetli pas, Opta sayıları; topla oynama çok az). Yoksa alan yok. Site: Özet'in en üstünde grafik |

### Yarı istatistikleri (maç içeriği `yari`)

`yari: [1. yarı, 2. yarı | null]`, her biri `[ev, dep]` (aşağıdaki sırada). Canlıda 1. yarı devre arasındaki istatistik (sunucu devre arası boyunca son çekileni alır), 2. yarı `null` (site toplamdan çıkarır; topla oynama ve pas isabeti yüzdesi çıkarılamadığı için 2. yarıda gösterilmez). Maç bitince sunucu bir kez `/fixtures/statistics?fixture=…&half=true` ister (2024 sezonundan beri); ikisi de oradan yazılır (Opta 19–21: 1. yarı devre arasındakinden, 2. yarı toplamdan çıkarılarak). Sunucu açılınca odadaki içerikten geri okunur. Sitede İstatistik sekmesinde Genel / 1. Yarı / 2. Yarı.

### İstatistik sırası

| Sıra | Ne | Sıra | Ne |
|---|---|---|---|
| 0 | İsabetli şut | 10 | Sarı kart |
| 1 | İsabetsiz şut | 11 | Kırmızı kart |
| 2 | Toplam şut | 12 | Kaleci kurtarışı |
| 3 | Engellenen şut | 13 | Toplam pas |
| 4 | Ceza sahası içi şut | 14 | İsabetli pas |
| 5 | Ceza sahası dışı şut | 15 | Pas isabeti (%) |
| 6 | Faul | 16 | Gol beklentisi (xG) |
| 7 | Korner | 17 | Önlenen gol |
| 8 | Ofsayt | 18 | Serbest vuruş |
| 9 | Topla oynama (%) | 19 | Ceza sahasında topla buluşma (Opta) |
| | | 20 | Kaçırılan büyük şans (Opta) |
| | | 21 | Direkten dönen top (Opta) |

19–21 yalnızca Opta liglerinde (yukarıda "Opta istatistikleri"); öbür maçlarda dizi 19 eleman.

### Oyuncu istatistiği sırası

`sunucu/bicim.js` → `OYUNCU_ALANLARI`: 0 oynadığı dakika, 1 yedekten girdi (1 / 0), 2 gol, 3 asist, 4 toplam şut, 5 isabetli şut, 6 ofsayt, 7 toplam pas, 8 kilit pas, 9 pas isabeti (%; API isabetli pas sayısı verirse toplam pasa bölünür), 10 top kapma, 11 şut engelleme, 12 pas arası, 13 ikili mücadele, 14 kazanılan ikili mücadele, 15 çalım denemesi, 16 başarılı çalım, 17 çalımlanma, 18 yaptığı faul, 19 maruz kaldığı faul, 20 sarı kart, 21 kırmızı kart, 22 kurtarış.

### Kadro (her takım için)

```
[diziliş, teknik direktör, [ilk 11], [yedekler]]
```

- İlk 11 oyuncusu: `[forma no, ad, mevki, sahadaki yer]`. Yer `"2:3"` = 2. sıra, 3. oyuncu (1. sıra kaleci)
- Yedek: `[forma no, ad, mevki]`
- Mevki: `G` kaleci, `D` defans, `M` orta saha, `F` forvet

---

## Oranlar

Maç öncesi oranlar (canlı değil). Günde 2 kez (06 ve 12, Türkiye saati; sunucu o saatte kapalıydıysa açılınca hemen) bugün ve sonraki 7 günün başlamamış maçları için 2 şirketin oranları lig lig çekilir. Her seçeneğin olasılığı şirket payı çıkarılarak bulunur, iki şirketin ortalaması alınır, Türkiye oranlarına benzemesi için pay eklenip oran yeniden hesaplanır (**tahmini**; pay `ayarlar.js` → `ORAN_PAY`). Şirket adları hiçbir yere yazılmaz. Başlamış maçların oranı bir daha yazılmaz.

Oranlar 100 ile çarpılmış tam sayıdır (`185` = 1,85). Barajlar dokümanda olduğu gibi (`"2.5"`), menü satırında 10 ile çarpılmış (`95` = 9,5).

### Maç içeriğinde ve R2 `oran/{gün}.json`'da `oran` (olmayan oran yazılmaz)

| Anahtar | Ne | Değer |
|---|---|---|
| `ms` | Maç sonucu | `[1, X, 2]` |
| `cs` | Çifte şans | `[1X, 12, X2]` |
| `iy` | İlk yarı sonucu | `[1, X, 2]` |
| `iyms` | İlk yarı / maç sonucu | `[1/1, 1/X, 1/2, X/1, X/X, X/2, 2/1, 2/X, 2/2]` |
| `kg` | Karşılıklı gol | `[var, yok]` |
| `au` | Gol alt / üst (0,5–4,5) | `{ "2.5": [alt, üst], ... }` |
| `iau` | İlk yarı gol alt / üst (0,5, 1,5) | `{ "0.5": [alt, üst], ... }` |
| `tc` | Toplam gol tek / çift | `[tek, çift]` |
| `hnd` | Handikaplı maç sonucu (ev sahibine −1 / +1) | `{ "-1": [1, X, 2], "1": [1, X, 2] }` |
| `tg` | Toplam gol aralığı | `[0-1, 2-3, 4-5, 6+]` |
| `skor` | Skor (en olası 18) | `{ "1-0": oran, ... }` |
| `kor`, `kart`, `ofs` | Korner, kart, ofsayt alt / üst (dengeye en yakın 3 baraj) | `{ "9.5": [alt, üst], ... }` |

### Menü satırı (`oran_gun`, `oran_lig`)

`oran_gun`: `"lig,ev,dep,saat,1,X,2,altı,üstü,korner barajı,alt,üst"`. Bugünün satırlarında lig, ev, dep ve saat boştur (sitede canlı skor listesinde var). Olmayan oran boş.

`oran_lig`: `"gün,ev,dep,saat,1,X,2,..."` (gün `2026-11-03`, saat Türkiye saati `2000`; 00:00–06:59 başlayan maç önceki günün maçıdır).

---

## Mesajlar (mesaj odası + D1)

Maç sayfasındaki Yorumlar. Okuma herkese açık; yazmak, oy ve şikayet için Google ile giriş ve rumuz gerekir. Telefon her yazma isteğiyle Firebase giriş kimliğini (ID token) gönderir; oda / Worker kimliği Google'ın herkese açık anahtarlarıyla doğrular (`oda/src/kimlik.js`, görünmez giriş yazamaz). Bütün sınırları oda denetler.

**Yorumlar mesaj odasında** (`oda/src/index.js` → MacOdasi; tablolar `yorum`, `oy`):

| Ne | Ayrıntı |
|---|---|
| Yorum | `{ id (oda verir: yazılma anı − 1 Ocak 2026, ms; hep artar, hiç tekrar etmez), u: yazanın kimliği, r: rumuz, t: metin (≤ 100 karakter), z: zaman (ms), y?: yanıtlanan yorum, b: beğeni, d: beğenmeme }`. Değiştirilemez, yazan silebilir. Yalnızca sunucunun "açık" bildirdiği maçlara yazılır (sunucu gördüğü her maçı bildirir). Şimdilik hiç silinmez |
| Oy | Yorum ve kişi başına `{ v: 1 beğeni, -1 beğenmeme, 0 geri alındı, n: kaç kez değişti }`. İlk oy n = 0, en fazla 2 değişiklik. Kendi yorumuna oy verilemez; sayılar oda tarafından tutulur |
| Okuma | Canlı ve başlamamış maçta maç sayfası açılınca odaya bağlanılır (içerik). Kesinleşmiş olabilecek maçta (bitmiş, başlamasının üzerinden 5 saat geçmiş) içerik önce R2'den okunur, odaya yalnızca Yorumlar sekmesi açılınca bağlanılır (R2'de dosya yoksa hemen). Yorumlar sekmesi açılınca (ve oda yeniden bağlanınca) son 20 yorum istenir, "Daha fazla göster" ile her seferinde 20 daha (en fazla 200). Ondan sonra yeni yorum, silinen yorum ve oy sayıları anında gelir (yorumları istememiş bağlantılara gitmez) |
| Mesajların biçimi | `oda/src/index.js` → MAÇ ODASI açıklaması (`c`, `x`, `b`, `r` mesajları; `daha`, `yaz`, `sil`, `oy`, `sikayet` istekleri) |

**Kullanıcı bilgileri D1'de** (Cloudflare D1, veritabanı `canli`; `oda/src/d1.js`), hesap işlemleri `/hesap` adresinden (`oda/src/hesap.js`; site Pages'teki geçitten, `functions/hesap`):

| Tablo | Ne |
|---|---|
| `kisi` | `uid, r: rumuz, k: kuralların kabul anı, b: 1 = yanıt bildirimleri kapalı` |
| `rumuz` | Küçük harfle rumuz → sahibi (benzersizlik). 3–15 karakter: harf (Türkçe dahil), rakam, alt çizgi |
| `rumuz_zaman` | Son rumuz değişikliği; haftada bir. Google hesabının kimliğine bağlı: hesap silinip yeniden açılsa da sürer (eski kayıtlarda uid) |
| `engel` | Kişinin engelledikleri. Engellenenin yorumları telefonda gizlenir, ondan yanıt bildirimi gelmez. Girişte okunur, telefondaki listeyle birleşir |
| `sessiz` | Kişinin, yanıtlarından bildirim almadığı kendi yorumları |
| `sikayet` | Şikayetler (her kişi bir yorumu bir kez); `mac, mesaj, uid, z`. Şimdilik yalnızca Cloudflare panelinden (D1 → canli → Console) bakılır |
| `yorumlar` | Kişinin yorumları `g: Google kimliği, z: yazılma anı, mac, uid, mesaj, s: 1 = silindi` (dizinsiz tablo; yorum başına 1 satır). Günde en fazla 20 ve 30 saniyede 1 yorum buradan sayılır (Türkiye saatiyle gün; silinenler de sayılır). Hesap silinince bulmak için de. Eski kayıtlar `g = "u:" + uid` |
| `bildirim_son` | Son yanıt bildirimi (aynı kişiden aynı kişiye 10 dakikada bir) |

- Küfür ve bağlantı filtresi: depodaki `kufur.json` (kök, tam kelime, bağlantı, izinli kelimeler); oda yorumu ve rumuzu yayınlamadan önce kontrol eder (`oda/src/filtre.js`), uygunsuzsa hiç yazılmaz.
- Yanıt bildirimi: yeni yorumda `@rumuz` (en fazla 2) geçerse oda bildirim odasına ekler; oda o kişinin zil kaydı olan cihazlarının anahtarlarını bulur, sunucu (`/oda/bildirim`'e bağlı) onlara gönderir (bağlantı `#mac={no}&yorum` Yorumlar'ı açar). Gitmez: kendine, yanıt bildirimlerini kapatana, göndereni engelleyene ya da göndericinin engellediğine, yanıtlanan yorumu için bildirimi kapatana, aynı gönderenden 10 dakika içinde ikinci kez. Kuyrukta 10 dakikadan eski iş gönderilmez. İzin ilk mesajdan sonra bir kez sorulur.
- Yorum başına yazma: oda 1 satır (yorum), D1 1 satır (`yorumlar`). Silme: oda 1, D1 1 (silindi işareti).
- Hesap silinince: yorumlar, `kisi`, `engel`, `sessiz`, rumuz ve giriş kaydı silinir; `yorumlar`'da eski günlerin kayıtları silinir, bugünküler kişiden ayrılıp kalır (yeniden açılan hesap kalan hakkından devam eder). Oylar, `rumuz_zaman` ve şikayetler kalır.
- Henüz yok: eski yorumları silme (ör. her maçta son 100), yönetim sayfasında şikayetler.

---

## `sistem/durum`

| Alan | Açıklama |
|---|---|
| `calisiyor` | true |
| `son_tur` | Sunucunun son çalıştığı zaman. **Birkaç dakikadan eskiyse sunucu durmuş demektir** |
| `son_canli_istek` | Son canlı skor isteği |
| `canli_mac` | Şu an canlı maç sayısı |
| `takip_edilen_mac` | Dün, bugün ve 7 gün ileri takip edilen maç sayısı |
| `kalan_istek` / `gunluk_hak` | API-Football'da bugün kalan istek / günlük hak |
| `acilistan_beri_istek` / `acilistan_beri_yazma` | Sunucu son açıldığından beri API isteği / Firestore yazması |
| `son_hata` | Son turdaki hata (yoksa `null`) |
| `r2_son_hata` / `oda_son_hata` | R2'ye / odalara son yazmadaki hata (yoksa `null`) |

---

## Zil kayıtları (bildirim odası)

Bildirim için Google girişi şart. Girişsizken zil açılınca maç Kayıtlı Maçlarım'a eklenir, oturumda bir kez "Bildirim almak için Google ile giriş yapmalısın" penceresi çıkar; giriş yapınca kayıt gönderilir. Kullanıcı bir maçın zilini açınca / kapatınca, Google ile giriş / çıkış yapınca (bildirim izni verdiyse) site `POST /hesap/zil` ile bildirim odasına gönderir (`oda/src/index.js` → BildirimOdasi, tablo `zil`). Kullanıcı hissetmez: zil değişince 2 sn beklenir (birçok değişiklik tek seferde), sayfadan çıkarken beklemeden gönderilir. Son gönderilen telefonda saklanır; değişmediyse gönderilmez. Bitmiş maçlar (sitede MS) kayda girmez: kaldırılınca ya da maç bitince gönderim olmaz, bir sonraki gönderimde listeden düşer. Açılışta, bütün dosyalar indikten sonra (en son) bildirim anahtarı ve kayıt kontrol edilir, değiştiyse (ya da sayfadan çıkarken gönderilen onaylanmadıysa) gönderilir. Görünmez giriş kullanılmaz.

| Alan | Açıklama |
|---|---|
| `cihaz` | Cihazın telefonda saklanan rastgele numarası (kaydın anahtarı; bir kişinin her cihazı ayrı kayıt) |
| `token` | Cihazın bildirim anahtarı (Firebase verir) |
| `maclar` | Zili açık maçların numaraları, en fazla 100 |
| `kisi` | O cihazda Google ile giriş yapan kişinin kimliği: yalnızca geçerli Google giriş kimliğiyle yazılır. Çıkışta ve hesap silinince cihazın listesi boşaltılır, kişi silinir (sunucu aboneliklerden çıkar). Yanıt bildirimleri kişinin bütün cihazlarına gider |
| `tur` | `site` (ileride uygulama: `uygulama`) |
| `z` | Değişme sırası (oda verir; bütün odada hep artar) |
| `n` | Telefonun kayıt numarası (her gönderimde artar; oda satırdakinden küçük ya da eşit numaralı kaydı yok sayar: ters sırada gelen eski kayıt yenisini ezmez) |

Kötüye kullanıma karşı, kişi başına (Google hesabı): en fazla 5 cihaz (6. bağlanınca en eskisinin listesi boşaltılır, kişiden ayrılır); günde en fazla 5 yeni cihaz (kalıcı sayaç, tablo `yeni_kisi`); dakikada en fazla 50, günde en fazla 200 zil değişikliği (bellekte: ek yazma olmasın diye; oda yeniden başlayınca sıfırlanır; yalnızca yazılan değişiklikler sayılır). Sınırda oda `429 { hata: "sinir", tur: "dakika" | "gun" | "cihaz" }` döner; telefon zili son kabul edilen haline döndürür (kayıtlı maçlar, Genel / Korner; telefonda saklanır), uyarı gösterir, yeniden denemez. Girişsiz istek `401 { hata: "giris" }`. Girişsiz eski kayıtlar oda bir kez boşaltır.

**Kayıt başına 1 satır yazma, kayıpsız:**
- Kayıt gelince cihazın satırının üstüne son hal yazılır (1 satır; aynı hal ya da eski numaralı kayıt gelirse hiç yazılmaz). Dizinli sütunlar (`token`, `kisi`) yalnızca değiştiyse yazılır (aynı değer yazılsa da dizin satırları yeniden yazılıyor). Anahtar değişince 2, yeni cihazda ~6 satır.
- Oda son hali hemen sunucuya gönderir: `{ t: "z", cihaz, z, token, maclar }`. Onay beklemez, onay yazmaz.
- Ekleme / çıkarma farkını sunucu hesaplar (`sunucu/zil.js`): her cihazın istenen (odadan gelen son) ve yapılan (abone olunan) halini kendi diskinde tutar (`/var/lib/canli/zil.jsonl`, satır satır, sona eklenir; büyüyünce sıkıştırılır). Yeni maçlara abone olur, listeden çıkanlardan (bitmiş maçlar dahil) çıkar, anahtar değiştiyse eski anahtarı çıkarır; aynı anahtar başka cihaz kaydında o maçı istiyorsa çıkarmaz. Yapamazsa o cihazı 10 dk sonra yeniden dener (sunucu yeniden başlasa da diskten).
- Sunucu bağlanınca `{ zil_son: z }` der (eksiksiz aldığı son z); oda z'si bundan büyük satırları sırayla gönderir, ardından `{ t: "zs", z }`. Bağlantı kopukken birkaç değişiklik olduysa yalnızca son hal gider; sunucu kendi kopyasıyla karşılaştırdığı için aradakiler doğru uygulanır. Sunucunun diski silinirse oda her şeyi yeniden gönderir (aynı abonelik zararsız).
- Yanıt bildirimleri (`t: "i"`) kuyruk tablosunda kalır (`{ ack: no }`).
- Sunucunun disk dizini systemd'den (`canli.service` → `StateDirectory=canli`). Dizin yazılamazsa sunucu bellekte sürer ve günlüğe yazar.

Geçersizleşen anahtarın kayıtları sunucunun bildirmesiyle silinir. Sen bakarsın: `{ODA_ADRES}/bak/bildirim?anahtar={ODA_ANAHTAR}`.

Bildirimler: gol, VAR gol iptali, kırmızı kart, kaçan penaltı (yalnızca API, penaltı atışlarında değil), maç başladı, devre arası, ikinci yarı başladı, maç sonu. Kayıttaki `maclar`da maç no genel bildirimler (konu `mac-{no}`), `k` + maç no korner bildirimi (konu `mac-k{no}`): sitede zile basılı tutunca açılan menüde Genel / Korner (kapalı maçta ikisi de boş açılır, seçilen yalnızca onunla kaydeder; zile dokunmak yalnızca Genel); ikisi de kapanırsa maç kayıttan çıkar. Korner bildirimi yalnızca hızlı kaynağın `c` alanından (odada `hc`), API'de canlı görünen maçta, bir takımın korneri artınca; ilk gelen değer yalnızca kaydedilir. Başlık "🚩 Korner: takım", alt satır "dakika Ev a - b Dep" (korner sayıları; skor yok). Yalnızca canlı saatlerde (12:30–01:00) gönderilir. Eski Firestore `zil/{…}` kayıtları sunucu açılınca silinir (kuralı kaldırıldı).
