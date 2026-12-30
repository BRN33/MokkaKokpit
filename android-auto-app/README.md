# Mokka Kokpit — Android Auto & Telefon APK Projesi

Bu klasör, **2024 Opel Mokka** için hazırlanmış **çevrimdışı yedekli WebView + yerel Bluetooth + sensör köprüsü + uygulama içi güncelleme kontrolü + Android Auto (`MediaBrowserService`)** Kotlin projesidir.

## Hazır APK İndir
Derleme yapmak istemiyorsanız deponun **Releases** (`releases/latest`) sayfasından **`MokkaKokpit.apk`** dosyasını doğrudan indirip kurabilirsiniz.

## Kendiniz Derlemek İsterseniz
### Yöntem 1: GitHub Actions (Önerilen)
1. Depoyu fork'layın veya kendi GitHub deponuza yükleyin (`.github/workflows/build-apk.yml` dahil).
2. **İsteğe bağlı ama önerilir:** Güncellemelerin eski uygulamayı silmeden kurulabilmesi için ana dizindeki `README.md` dosyasında anlatılan **Sabit İmza Anahtarı** secret'larını (`RELEASE_KEYSTORE_*` veya `DEBUG_KEYSTORE_BASE64`) tanımlayın.
3. **Actions** sekmesinde iş bitince **Releases** bölümünden imzalı `MokkaKokpit.apk` dosyasını indirin.

### Yöntem 2: Android Studio
1. Android Studio ile doğrudan bu klasörü (`android-auto-app`) açın.
2. Gradle senkronizasyonu bitince **Build → Build Bundle(s) / APK(s) → Build APK(s)** seçin.
3. Oluşan `app/build/outputs/apk/debug/app-debug.apk` dosyasını telefonunuza kurun.

## Android Auto Kurulumu
1. Telefonda **Android Auto → Ayarlar → Geliştirici Ayarları → Bilinmeyen kaynaklar** seçeneğini açın.
2. **Başlatıcıyı özelleştir** listesinden **Mokka Kokpit**'i işaretleyin.
3. Uygulama açılışta **Konum** ve **Bluetooth** izinlerini sırayla ister; izinler verildikten sonra Android Auto bağlantısında canlı GPS hız kadranı otomatik başlar.

## Güvenlik Notu
- `allowBackup="false"`, `usesCleartextTraffic="false"` ve kapalı WebView dosya erişimi aktiftir.
- İmzalı anahtar dosyaları (`.jks`, `.keystore`) asla repoya eklenmemelidir.
