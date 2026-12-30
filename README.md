# Mokka Kokpit

**2024 Opel Mokka (Siyah / Kırmızı Çıtalı GS)** için tasarlanmış, çevrimdışı çalışabilen **PWA + Android APK + Android Auto** araç kokpiti uygulaması.

---

## Özellikler

- **Pure Panel Sürüş Ekranı:** Canlı GPS hız kadranı, pusula, rakım, hassasiyet, sefer mesafesi, sürüş süresi ve maksimum hız.
- **7 İnç Ekran & Kaydırmalı Geçiş:** Sayfalar arası sağa-sola kaydırma, altta ok/nokta göstergeleri ve gerçek **Tam Ekran** modu.
- **Gerçek Cihaz & Sensör Verileri:** Telefon pil yüzdesi, şarj durumu, hareket sensörü (G kuvveti), eşleşmiş Bluetooth cihaz sayısı.
- **Seyir, Bakım ve Rotalar:** Yakıt/şarj günlüğü ve tüketim hesabı, bakım/muayene hatırlatıcıları, park konumu kaydı ve tek dokunuşla Google Haritalar / Waze / Hızlı Arama.
- **Uygulama İçi Güncelleme Kontrolü:** Android uygulamasındaki **Bağlantı → Güncellemeyi Kontrol Et** butonu yeni sürümü GitHub Releases üzerinden kontrol eder, doğrular, indirir ve yükleyiciyi başlatır.
- **Android Auto Desteği:** *Bilinmeyen kaynaklar* açıkken doğrudan Android Auto başlatıcısında görünür ve canlı GPS hız kadranını medya kartında gösterir.

---

## Kurulum (Herkes İçin — Kod Bilgisi Gerekmez)

### Yöntem 1: Android Telefon / APK (Önerilen)
1. Sağdaki **[Releases (Son Sürüm)](../../releases/latest)** sayfasına girin.
2. **`MokkaKokpit.apk`** dosyasını indirip telefonunuza kurun. (Gerekirse *"Bilinmeyen uygulamaları yükle"* iznini onaylayın.)
3. Uygulama açıldığında istenen **Konum** ve **Bluetooth** izinlerini onaylayın.
4. **Android Auto için:** Telefonunuzda *Android Auto → Ayarlar → Geliştirici Ayarları → Bilinmeyen kaynaklar* seçeneğini açın, ardından *Başlatıcıyı özelleştir* listesinden **Mokka Kokpit**'i işaretleyin.

### Yöntem 2: Web / iPhone / Tarayıcı (PWA)
- Tarayıcıdan canlı uygulamayı açın ve **Ana Ekrana Ekle** seçeneğiyle tam ekran uygulama olarak kurun.
- İnternet bağlantısı olmasa bile yerel olarak çalışmaya devam eder.

---

## Eski Uygulamayı Silmeden Güncelleme (Depo Sahipleri İçin Tek Seferlik Ayar)

GitHub Actions her derlemede yeni bir geçici imza anahtarı üretirse Android yeni APK'yı eskisinin üzerine kuramaz (*"Uygulama yüklenemedi"* hatası). **Bu sorunu kalıcı olarak çözmek için** kendi deponuzda **bir kez** sabit imza anahtarı ekleyin:

1. Bilgisayarınızda bir imza anahtarı oluşturun (veya mevcut `~/.android/debug.keystore` dosyanızı kullanın):
   ```bash
   keytool -genkeypair -v -keystore mokka-release.jks -alias mokka -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Dosyayı Base64 metnine çevirin:
   - **Windows (PowerShell):** `[Convert]::ToBase64String([IO.File]::ReadAllBytes("mokka-release.jks")) | Set-Clipboard`
   - **macOS / Linux:** `base64 -w 0 mokka-release.jks`
3. GitHub deponuzda **Settings → Secrets and variables → Actions → New repository secret** bölümüne şunları ekleyin:
   - `RELEASE_KEYSTORE_BASE64`: Kopyaladığınız Base64 metni
   - `RELEASE_KEYSTORE_PASSWORD`: Belirlediğiniz keystore şifresi
   - `RELEASE_KEY_ALIAS`: `mokka`
   - `RELEASE_KEY_PASSWORD`: Belirlediğiniz anahtar şifresi
   *(Alternatif olarak yalnızca tek bir secret ile devam etmek isterseniz mevcut `debug.keystore` dosyanızı `DEBUG_KEYSTORE_BASE64` adıyla ekleyebilirsiniz.)*

> **Önemli:** İmza anahtarı dosyanızı (`.jks` / `.keystore`) asla repoya yüklemeyin (`.gitignore` otomatik korur). Sabit anahtara ilk geçişte eski uygulamayı **bir kez** kaldırıp yenisini kurduktan sonra, sonraki tüm güncellemeler doğrudan üzerine yüklenir ve verileriniz korunur.

---

## Gizlilik ve Güvenlik

- **%100 Yerel Veri:** Araç profili, plaka, park konumu, yakıt kayıtları, bakım planı ve kişiler **yalnızca kullanıcının kendi cihazında** (`localStorage`) saklanır; hiçbir sunucuya gönderilmez.
- **Kişisel Bilgi Yok:** Açık kaynak kodda gerçek plaka, adres, e-posta, telefon numarası veya kişisel fotoğraf bulunmaz. Kişisel klasörler `.gitignore` ile korunur.
- **Android Güvenliği:**
  - `android:allowBackup="false"` (bulut/ADB üzerinden yetkisiz yedek çıkarma kapalı)
  - `usesCleartextTraffic="false"` (yalnızca HTTPS)
  - WebView'da yerel dosya/karışık içerik erişimi kapalı (`allowFileAccess = false`, `allowContentAccess = false`, `MIXED_CONTENT_NEVER_ALLOW`)
  - Uygulama içi APK güncelleyici yalnızca `https://` ve GitHub resmi alan adlarını (`github.com`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com`) kabul eder; yüklemeden önce ZIP bütünlüğünü ve paket adını (`com.mokka.kokpit`) doğrular.
- **Donanım Sınırı (Şeffaflık Notu):** Standart Android Auto üzerinden motor devri (RPM), soğutma suyu sıcaklığı ve gerçek yakıt deposu yüzdesi okunamaz; bu veriler için araca takılan bir **ELM327 Bluetooth OBD-II** adaptörü gerekir. Ayrıca Google, *Bilinmeyen kaynaklar* altındaki uygulamalarda kendi standart medya arayüzünü zorunlu tutar.

---

## Yasal Uyarı

Bu proje bağımsız bir topluluk çalışmasıdır; **Opel** veya **Stellantis** ile resmi bir bağlantısı yoktur. Araç kullanırken ekranla etkileşime girmeyin ve her zaman trafik kurallarına uyun.
