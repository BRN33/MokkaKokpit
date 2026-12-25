# Mokka Kokpit — Android Auto APK Projesi

Bu klasör, **2024 Opel Mokka** için hazırlanmış **çevrimdışı telefon uygulaması + Android Auto (`CarAppService`)** Kotlin projesidir.
Mokka Kokpit web uygulamasının tamamı `app/src/main/assets/www/` içine gömülüdür; böylece APK internetsiz bile çalışır.

## APK Dosyasını Oluşturma (2 Yöntem)

### Yöntem 1: Bilgisayara Hiçbir Şey Kurmadan (GitHub Actions — Önerilen, ~2 Dakika)
1. [github.com](https://github.com) üzerinde yeni ve ücretsiz (isterseniz *Private*) bir depo (repository) oluşturun.
2. Bu ZIP içindeki **tüm dosya ve klasörleri** (`.github/workflows/build-apk.yml` dahil!) depoya yükleyin.
3. Depoda **Actions** sekmesine girin → **Mokka Kokpit APK Derle** çalışmasını açın (otomatik başlar).
4. İşlem bitince (yeşil tik) sayfanın en altındaki **Artifacts → MokkaKokpit-debug-apk** bağlantısından **`app-debug.apk`** dosyasını telefonunuza indirin.

### Yöntem 2: Bilgisayarda Android Studio ile
1. Android Studio'yu açın ve bu klasörü (`android-auto-app`) proje olarak seçin.
2. Gradle senkronizasyonu bitince üst menüden **Build → Build Bundle(s) / APK(s) → Build APK(s)** seçin.
3. Oluşan `app/build/outputs/apk/debug/app-debug.apk` dosyasını telefonunuza kopyalayıp kurun.

## Telefona ve 2024 Opel Mokka Android Auto'ya Kurulum
1. `app-debug.apk` dosyasına dokunun ve gerekirse "Bilinmeyen uygulamaları yükle" iznini onaylayın.
2. Android Auto **Geliştirici Ayarları** bölümünde **Bilinmeyen kaynaklar** işaretli olduğu için (zaten açmışsınız) telefonunuzu 2024 Mokka'ya USB-C kablo veya Bluetooth/kablosuz Android Auto ile bağlayın.
3. Mokka Pure Panel uygulama çekmecesinde **Mokka Kokpit** simgesi görünecektir.
