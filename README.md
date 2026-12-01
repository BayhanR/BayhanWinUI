# BayhanWinUİ

BayhanWinUİ, Windows 10 ve 11 için ücretsiz ve açık kaynaklı bir üst panel ve görev panelidir. Arayüz Türkçedir. Üst panel imleci yaklaştırınca yaylı animasyonla açılır ve araçlar arasında yumuşak geçişler kullanır.

## Kurulum ve kullanım

1. Windows x64 ZIP paketinin tamamını bir klasöre çıkar.
2. `BayhanWinUI.exe` dosyasını aç. İlk açılış penceresinde kullanmak istediğin seçenekleri seç.
3. Üst paneli açmak için imleci ekranın üst ortasına getir. `Ctrl+Alt+N` ile üst panelin görünümünü değiştir.
4. Alt panel varsayılan olarak görünür. Sistem tepsisinde BayhanWinUİ simgesine sağ tıklayarak veya **Ayarlar → Sistem → Alt görev panelini göster** seçeneğinden açıp kapatabilirsin.

Alt panel, Windows görev çubuğunun üzerinde durur. Windows görev çubuğunu otomatik gizlemek istersen **Windows Ayarları → Kişiselleştirme → Görev çubuğu** bölümünden bunu açabilirsin. Windows 11 Araç Takımları düğmesi, Windows 11’de görünür.

Alt paneldeki hoparlör simgesinden Windows'un varsayılan ses çıkışını veya mikrofon girişini seçebilirsin. Alt panele sağ tıklayınca Görev Yöneticisi, Görev Görünümü, Masaüstünü Göster ve görev çubuğu ayarları açılır.

## Özellikler

- **Alt görev paneli** — Başlat, dosya ve uygulama arama, Dosya Gezgini, Görev Görünümü, açık uygulamalara geçiş, Windows hızlı ayarları, varsayılan ses giriş ve çıkış seçimi, bildirim merkezi, saat ve takvim.
- **Üst panel** — Müzik denetimleri ve senkron şarkı sözleri, pano geçmişi, sürükle-bırak dosya rafı ve QR kodla aynı ağda telefonla dosya aktarımı.
- **Verimlilik** — Hatırlatıcılar, Pomodoro ve kronometre, dünya saati, notlar, hava durumu, takvim ve sistem istatistikleri.
- **Özelleştirme** — Tema, vurgu rengi, panel şekli ve hareket seçenekleri. Hareketi azaltmak için Ayarlar’daki **Hareket** seçeneğini kullanabilirsin.
- **Entegrasyonlar** — Windows bildirimleri, Codex ve Claude Code oturum durumu ve OBS kayıt denetimleri. Bazı entegrasyonlar ek ayar gerektirir.

## Boşta çalışma

Alt panel açık uygulamaları imleç veya klavye odağı geldiğinde yeniler. Ses aygıtları seçici açıldığında sorgulanır. Alt panel saati dakika başlarında, müzik göstergesi ise yeni ses verisi geldiğinde güncellenir.

## Kaynaktan çalıştırma

Windows x64 ve Node.js 22 veya daha yeni bir sürüm gerekir.

```powershell
npm ci
npm start
```

Testleri çalıştırmak için `npm test`, taşınabilir Windows ZIP dosyasını üretmek için `npm run dist` kullan. Oluşan paket `dist` klasöründedir.

## Lisans

BayhanWinUİ, [Islet 2.6.14](https://github.com/goprocker/Islet/tree/v2.6.14) tabanlıdır. Islet ve BayhanWinUİ MIT lisanslıdır. Lisans metni ve telif bildirimleri [LICENSE](LICENSE) dosyasındadır.
