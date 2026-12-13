/*
 * D1 veritabanı (canli): kullanıcı bilgileri. Yapı: sunucu/VERITABANI.md → "Mesajlar".
 * Tablolar ilk kullanımda kurulur (yoksa).
 *
 *   kisi (uid, r: rumuz, k: kuralların kabul anı, b: 1 = yanıt bildirimleri kapalı)
 *   rumuz (ad: küçük harfle rumuz, uid)                 rumuzun sahibi (benzersizlik)
 *   rumuz_zaman (uid: Google kimliği, z)                son rumuz değişikliği (haftada bir); Google kimliğine bağlı, hesap silinip
 *                                                        yeniden açılsa da kalır (eski kayıtlarda uid)
 *   engel (uid, kim)                                    kişinin engelledikleri
 *   sessiz (uid, mac, mesaj)                            kişinin, yanıtlarından bildirim almadığı kendi yorumları
 *   sikayet (mac, mesaj, uid, z)                        şikayetler (her kişi bir yorumu bir kez); hesap silinse de kalır
 *   yorumlar (g: Google kimliği, z: yazılma anı, mac, uid, mesaj, s: 1 = silindi)   kişinin yorumları. Yorum başına 1 satır
 *                                                        (dizinsiz tablo: satırlar g, z sırasıyla durur). Günde 20 ve 30 saniyede 1
 *                                                        sınırı buradan sayılır (silinenler de sayılır). Hesap silinince bugünkü
 *                                                        satırlar kişiden ayrılıp kalır (yeniden açılan hesap kalan hakkından devam eder),
 *                                                        eskileri silinir. Eski kayıtlar (Google kimliği bilinmeyen) "u:" + uid ile.
 *   bildirim_son (cift: "gönderen>alan", z)            son yanıt bildirimi (aynı kişiden 10 dakikada bir)
 */

const TABLOLAR = [
    'CREATE TABLE IF NOT EXISTS kisi (uid TEXT PRIMARY KEY, r TEXT, k INTEGER, b INTEGER NOT NULL DEFAULT 0)',
    'CREATE TABLE IF NOT EXISTS rumuz (ad TEXT PRIMARY KEY, uid TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS rumuz_zaman (uid TEXT PRIMARY KEY, z INTEGER NOT NULL)',
    'CREATE TABLE IF NOT EXISTS engel (uid TEXT NOT NULL, kim TEXT NOT NULL, PRIMARY KEY (uid, kim))',
    'CREATE TABLE IF NOT EXISTS sessiz (uid TEXT NOT NULL, mac TEXT NOT NULL, mesaj TEXT NOT NULL, PRIMARY KEY (uid, mac, mesaj))',
    'CREATE TABLE IF NOT EXISTS sikayet (mac TEXT NOT NULL, mesaj TEXT NOT NULL, uid TEXT NOT NULL, z INTEGER NOT NULL, PRIMARY KEY (mac, mesaj, uid))',
    'CREATE TABLE IF NOT EXISTS yorumlar (g TEXT NOT NULL, z INTEGER NOT NULL, mac TEXT NOT NULL, uid TEXT NOT NULL, mesaj TEXT NOT NULL, ' +
        's INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (g, z, mac)) WITHOUT ROWID',
    'CREATE TABLE IF NOT EXISTS bildirim_son (cift TEXT PRIMARY KEY, z INTEGER NOT NULL)'
];

let hazir = null;

/* Eski yapıdan geçiş (bir kez): mesajlarim → yorumlar ("u:" + uid ile; z yerine yorum no: bugüne sayılmaz), sayac kalkar */
async function gecis(db) {
    const eski = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('mesajlarim', 'sayac')").all();
    const adlar = eski.results.map(x => x.name);
    const isler = [];
    if (adlar.includes('mesajlarim'))
        isler.push(db.prepare("INSERT OR IGNORE INTO yorumlar (g, z, mac, uid, mesaj) SELECT 'u:' || uid, CAST(mesaj AS INTEGER), mac, uid, mesaj FROM mesajlarim"),
            db.prepare('DROP TABLE mesajlarim'));
    if (adlar.includes('sayac'))
        isler.push(db.prepare('DROP TABLE sayac'));
    if (isler.length)
        await db.batch(isler);
}

/* Veritabanı (tablolar kurulmuş olarak) */
export async function d1(env) {
    if (!hazir)
        hazir = env.DB.batch(TABLOLAR.map(t => env.DB.prepare(t))).then(() => gecis(env.DB)).catch(e => {
            hazir = null;
            throw e;
        });
    await hazir;
    return env.DB;
}

export const RUMUZ = /^[A-Za-z0-9_çğıöşüÇĞİÖŞÜ]{3,15}$/;
export const rumuzAnahtari = ad => ad.toLocaleLowerCase('tr');
