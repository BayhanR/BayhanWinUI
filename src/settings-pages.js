// Windows Settings pages the Start search can open, like typing "ekran ayarları" in Windows Start.
// Each page has a Turkish name, extra words people type for it, and the ms-settings: address.
const PAGES = [
  ["display", "Ekran ayarları", "ekran monitör çözünürlük ölçek parlaklık hdr display yenileme hızı hz", "ms-settings:display"],
  ["project", "Yansıt · ikinci ekran", "yansıt projeksiyon çoğalt genişlet ikinci ekran projektör monitör", "ms-settings-displays-topology:projection"],
  ["nightlight", "Gece ışığı", "gece ışığı mavi ışık night light göz", "ms-settings:nightlight"],
  ["sound", "Ses ayarları", "ses hoparlör kulaklık mikrofon çıkış giriş sound", "ms-settings:sound"],
  ["volume", "Ses karıştırıcı", "ses düzeyi uygulama karıştırıcı mixer", "ms-settings:apps-volume"],
  ["bluetooth", "Bluetooth ve cihazlar", "bluetooth cihaz kulaklık mouse fare klavye eşleştir", "ms-settings:bluetooth"],
  ["printers", "Yazıcılar ve tarayıcılar", "yazıcı tarayıcı printer", "ms-settings:printers"],
  ["mouse", "Fare", "fare mouse imleç hız tekerlek", "ms-settings:mousetouchpad"],
  ["touchpad", "Dokunmatik yüzey", "touchpad dokunmatik yüzey hareket", "ms-settings:devices-touchpad"],
  ["wifi", "Wi-Fi", "wifi kablosuz internet ağ", "ms-settings:network-wifi"],
  ["ethernet", "Ethernet", "ethernet kablo internet ağ", "ms-settings:network-ethernet"],
  ["network", "Ağ ve internet", "ağ internet bağlantı ip dns proxy", "ms-settings:network-status"],
  ["vpn", "VPN", "vpn", "ms-settings:network-vpn"],
  ["hotspot", "Mobil etkin nokta", "hotspot etkin nokta paylaş internet", "ms-settings:network-mobilehotspot"],
  ["airplane", "Uçak modu", "uçak modu airplane", "ms-settings:network-airplanemode"],
  ["personalize", "Kişiselleştirme", "kişiselleştir tema görünüm", "ms-settings:personalization"],
  ["background", "Arka plan · duvar kâğıdı", "arka plan duvar kağıdı wallpaper resim", "ms-settings:personalization-background"],
  ["colors", "Renkler", "renk koyu mod açık mod tema karanlık dark", "ms-settings:colors"],
  ["lockscreen", "Kilit ekranı", "kilit ekranı lock", "ms-settings:lockscreen"],
  ["taskbar", "Görev çubuğu ayarları", "görev çubuğu taskbar", "ms-settings:taskbar"],
  ["fonts", "Yazı tipleri", "yazı tipi font", "ms-settings:fonts"],
  ["apps", "Yüklü uygulamalar", "uygulama kaldır program sil yüklü", "ms-settings:appsfeatures"],
  ["defaultapps", "Varsayılan uygulamalar", "varsayılan tarayıcı uygulama aç", "ms-settings:defaultapps"],
  ["startup", "Başlangıç uygulamaları", "başlangıç açılış startup otomatik başlat", "ms-settings:startupapps"],
  ["accounts", "Hesaplar", "hesap kullanıcı microsoft account", "ms-settings:accounts"],
  ["signin", "Oturum açma seçenekleri", "parola şifre pin oturum açma hello yüz parmak izi", "ms-settings:signinoptions"],
  ["datetime", "Tarih ve saat", "tarih saat zaman dilimi", "ms-settings:dateandtime"],
  ["language", "Dil ve bölge", "dil bölge klavye türkçe ingilizce", "ms-settings:regionlanguage"],
  ["gaming", "Oyun modu", "oyun mod game", "ms-settings:gaming-gamemode"],
  ["graphics", "Grafik ayarları", "grafik ekran kartı gpu performans", "ms-settings:display-advancedgraphics"],
  ["power", "Güç ve pil", "güç pil batarya uyku enerji", "ms-settings:powersleep"],
  ["storage", "Depolama", "depolama disk alan temizle", "ms-settings:storagesense"],
  ["notifications", "Bildirimler", "bildirim rahatsız etme odak", "ms-settings:notifications"],
  ["clipboard", "Pano", "pano kopyala yapıştır geçmiş", "ms-settings:clipboard"],
  ["about", "Sistem hakkında", "hakkında bilgisayar adı özellikler ram işlemci", "ms-settings:about"],
  ["update", "Windows Update", "güncelleme update", "ms-settings:windowsupdate"],
  ["security", "Windows Güvenliği", "güvenlik antivirüs defender virüs", "ms-settings:windowsdefender"],
  ["privacy", "Gizlilik ve güvenlik", "gizlilik izin kamera mikrofon konum", "ms-settings:privacy"],
  ["accessibility", "Erişilebilirlik", "erişilebilirlik büyüteç metin boyutu", "ms-settings:easeofaccess"],
  ["recovery", "Kurtarma", "kurtarma sıfırla reset", "ms-settings:recovery"],
  ["settings", "Ayarlar", "ayarlar settings", "ms-settings:"],
].map(([key, name, words, uri]) => ({ key, name, words, uri }));

const byKey = new Map(PAGES.map(page => [page.key, page]));
const lower = text => text.toLocaleLowerCase("tr-TR");
const words = text => lower(text).split(/[\s\-·.()]+/).filter(Boolean);

// every typed word must start a word of the name or the extra words; "ayar" and "ayarları" are
// stripped so "ekran ayarları" finds Ekran ayarları and "ekran" alone does too
function match(query, limit = 4) {
  const typed = words(query).filter(word => !/^ayar/.test(word) || words(query).length === 1);
  if (!typed.length || !typed.some(word => word.length >= 2)) return [];
  return PAGES.map((page, order) => {
    const name = words(page.name), extra = words(page.words);
    let score = 0;
    for (const word of typed) {
      if (name.some(part => part.startsWith(word))) score += 2;
      else if (extra.some(part => part.startsWith(word))) score += 1;
      else return null;
    }
    if (lower(page.name).startsWith(lower(query.trim()))) score += 2;
    return { page, score, order };
  }).filter(Boolean).sort((a, b) => b.score - a.score || a.order - b.order).slice(0, limit)
    .map(({ page }) => ({ key: page.key, name: page.name }));
}

module.exports = { PAGES, match, uri: key => byKey.get(key)?.uri || null };
