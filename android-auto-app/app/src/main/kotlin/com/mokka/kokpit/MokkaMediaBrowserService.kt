package com.mokka.kokpit

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaDescription
import android.media.MediaMetadata
import android.media.browse.MediaBrowser
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.net.Uri
import android.os.Bundle
import android.service.media.MediaBrowserService

/**
 * Android Auto "Bilinmeyen kaynaklar" (Unknown Sources) desteği için
 * MediaBrowserService tabanlı 2024 Opel Mokka Kokpit ekranı.
 * Play Console olmadan da Android Auto başlatıcısında görünür.
 */
class MokkaMediaBrowserService : MediaBrowserService() {

    private lateinit var mediaSession: MediaSession
    private var mokkaArtBitmap: Bitmap? = null

    override fun onCreate() {
        super.onCreate()

        mokkaArtBitmap = loadMokkaArt()

        mediaSession = MediaSession(this, "MokkaKokpitMediaSession").apply {
            setCallback(object : MediaSession.Callback() {
                override fun onPlayFromMediaId(mediaId: String?, extras: Bundle?) {
                    handleSelection(mediaId.orEmpty())
                }

                override fun onPlay() {
                    updateNowPlaying(
                        "2024 Opel Mokka",
                        "Mokka Kokpit",
                        "Hızlı İşlem sekmesinden seçim yapın"
                    )
                }

                override fun onPause() {
                    updatePlaybackState(PlaybackState.STATE_PAUSED)
                }
            })

            setPlaybackState(buildPlaybackState(PlaybackState.STATE_PAUSED))
            setMetadata(
                buildMetadata(
                    "2024 Opel Mokka",
                    "Mokka Kokpit",
                    "Ön 2.4 · Arka 2.2 bar · Bakım 15.000 km"
                )
            )
            isActive = true
        }

        sessionToken = mediaSession.sessionToken
    }

    override fun onDestroy() {
        mediaSession.isActive = false
        mediaSession.release()
        mokkaArtBitmap?.recycle()
        mokkaArtBitmap = null
        super.onDestroy()
    }

    override fun onGetRoot(
        clientPackageName: String,
        clientUid: Int,
        rootHints: Bundle?
    ): BrowserRoot {
        return BrowserRoot(ROOT_ID, null)
    }

    override fun onLoadChildren(
        parentId: String,
        result: Result<MutableList<MediaBrowser.MediaItem>>
    ) {
        val items = when (parentId) {
            // 2 kısa sekme: Android Auto'da "…" kırpılması ve "Diğer" sekmesi oluşmaz
            ROOT_ID -> mutableListOf(
                browsableItem(FOLDER_ACTIONS, "Hızlı İşlem", "Servis, yakıt, şarj ve yol yardım"),
                browsableItem(FOLDER_SPECS, "Mokka Bilgi", "Lastik basıncı ve bakım aralığı")
            )

            FOLDER_ACTIONS -> mutableListOf(
                playableItem(ID_SERVICE, "Opel Yetkili Servis", "En yakın servise rota başlat"),
                playableItem(ID_FUEL, "Akaryakıt İstasyonu", "Haritada ara ve rota başlat"),
                playableItem(ID_CHARGE, "Şarj İstasyonu", "Mokka Elektrik şarj noktaları"),
                playableItem(ID_ASSIST, "Opel Yol Yardım", "444 67 35 hattını ara"),
                playableItem(ID_EMERGENCY, "Acil Çağrı (112)", "Acil arama ekranını aç"),
                playableItem(ID_OPEN_PHONE, "Telefonda Kokpit", "Tam ekran GPS hız ve tüketim paneli")
            )

            FOLDER_SPECS -> mutableListOf(
                playableItem(ID_SPEC_TIRES, "Ön 2.4 · Arka 2.2 bar", "Soğuk lastik basınç referansı"),
                playableItem(ID_SPEC_SERVICE, "Periyodik Bakım", "Her 15.000 km veya 12 ayda bir"),
                playableItem(ID_SPEC_BRAKE, "Fren Hidroliği", "Her 2 yılda bir kontrol önerilir"),
                playableItem(ID_SPEC_TUV, "TÜVTÜRK Muayene", "İlk muayene 3 yıl sonunda")
            )

            else -> mutableListOf()
        }

        result.sendResult(items)
    }

    private fun handleSelection(id: String) {
        when (id) {
            ID_SERVICE -> {
                updateNowPlaying("Opel Yetkili Servis", "Navigasyon", "Haritada aranıyor...")
                launchIntent(Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=${Uri.encode("Opel Yetkili Servis")}")))
            }
            ID_FUEL -> {
                updateNowPlaying("Akaryakıt İstasyonu", "Navigasyon", "Haritada aranıyor...")
                launchIntent(Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=${Uri.encode("akaryakit istasyonu")}")))
            }
            ID_CHARGE -> {
                updateNowPlaying("Şarj İstasyonu", "Navigasyon", "Haritada aranıyor...")
                launchIntent(Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=${Uri.encode("elektrikli arac sarj istasyonu")}")))
            }
            ID_ASSIST -> {
                updateNowPlaying("Opel Yol Yardım", "444 67 35", "Arama başlatılıyor...")
                launchIntent(Intent(Intent.ACTION_DIAL, Uri.parse("tel:4446735")))
            }
            ID_EMERGENCY -> {
                updateNowPlaying("Acil Çağrı", "112", "Acil arama ekranı açılıyor...")
                launchIntent(Intent(Intent.ACTION_DIAL, Uri.parse("tel:112")))
            }
            ID_OPEN_PHONE -> {
                updateNowPlaying("Mokka Kokpit", "Telefon Ekranı", "GPS hız paneli açılıyor...")
                launchIntent(Intent(this, MainActivity::class.java))
            }
            ID_SPEC_TIRES -> updateNowPlaying("Lastik Basıncı", "Ön 2.4 · Arka 2.2 bar", "Soğuk lastik referansı")
            ID_SPEC_SERVICE -> updateNowPlaying("Periyodik Bakım", "15.000 km / 12 Ay", "Yağ ve filtre değişim aralığı")
            ID_SPEC_BRAKE -> updateNowPlaying("Fren Hidroliği", "2 Yılda Bir", "Balata ve hidrolik kontrolü")
            ID_SPEC_TUV -> updateNowPlaying("TÜVTÜRK Muayene", "3 Yıl", "İlk muayene periyodu")
        }
        updatePlaybackState(PlaybackState.STATE_PAUSED)
    }

    private fun loadMokkaArt(): Bitmap? {
        return try {
            val opts = BitmapFactory.Options().apply {
                inSampleSize = 2
                inPreferredConfig = Bitmap.Config.RGB_565
            }
            val decoded = BitmapFactory.decodeResource(resources, R.drawable.mokka_art, opts)
                ?: return null
            // Android Binder IPC sınırını (1 MB) aşmamak için güvenli 512px merkez kare/ölçekli kapak
            val size = minOf(decoded.width, decoded.height)
            val x = (decoded.width - size) / 2
            val y = (decoded.height - size) / 2
            val square = Bitmap.createBitmap(decoded, x, y, size, size)
            val scaled = Bitmap.createScaledBitmap(square, 512, 512, true)
            if (square != decoded && square != scaled) square.recycle()
            if (decoded != scaled) decoded.recycle()
            scaled
        } catch (_: Exception) {
            null
        }
    }

    private fun buildMetadata(title: String, artist: String, subtitle: String): MediaMetadata {
        val builder = MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
            .putString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE, subtitle)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, -1L)
        mokkaArtBitmap?.let { art ->
            builder.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, art)
            builder.putBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON, art)
        }
        return builder.build()
    }

    private fun launchIntent(intent: Intent) {
        try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(intent)
        } catch (_: Exception) {
            // Hedef uygulama cihazda yoksa sessiz geç
        }
    }

    private fun updateNowPlaying(title: String, artist: String, subtitle: String) {
        mediaSession.setMetadata(buildMetadata(title, artist, subtitle))
    }

    private fun updatePlaybackState(state: Int) {
        mediaSession.setPlaybackState(buildPlaybackState(state))
    }

    private fun buildPlaybackState(state: Int): PlaybackState {
        return PlaybackState.Builder()
            .setActions(
                PlaybackState.ACTION_PLAY or
                    PlaybackState.ACTION_PLAY_FROM_MEDIA_ID
            )
            .setState(state, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1.0f)
            .build()
    }

    private fun browsableItem(id: String, title: String, subtitle: String): MediaBrowser.MediaItem {
        val desc = MediaDescription.Builder()
            .setMediaId(id)
            .setTitle(title)
            .setSubtitle(subtitle)
            .build()
        return MediaBrowser.MediaItem(desc, MediaBrowser.MediaItem.FLAG_BROWSABLE)
    }

    private fun playableItem(id: String, title: String, subtitle: String): MediaBrowser.MediaItem {
        val desc = MediaDescription.Builder()
            .setMediaId(id)
            .setTitle(title)
            .setSubtitle(subtitle)
            .build()
        return MediaBrowser.MediaItem(desc, MediaBrowser.MediaItem.FLAG_PLAYABLE)
    }

    companion object {
        private const val ROOT_ID = "mokka_root"
        private const val FOLDER_ACTIONS = "folder_actions"
        private const val FOLDER_SPECS = "folder_specs"
        private const val ID_OPEN_PHONE = "open_phone"
        private const val ID_SERVICE = "action_service"
        private const val ID_FUEL = "action_fuel"
        private const val ID_CHARGE = "action_charge"
        private const val ID_ASSIST = "action_assist"
        private const val ID_EMERGENCY = "action_emergency"
        private const val ID_SPEC_TIRES = "spec_tires"
        private const val ID_SPEC_SERVICE = "spec_service"
        private const val ID_SPEC_BRAKE = "spec_brake"
        private const val ID_SPEC_TUV = "spec_tuv"
    }
}
