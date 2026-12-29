package com.mokka.kokpit

import android.content.Intent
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

    override fun onCreate() {
        super.onCreate()

        mediaSession = MediaSession(this, "MokkaKokpitMediaSession").apply {
            setCallback(object : MediaSession.Callback() {
                override fun onPlayFromMediaId(mediaId: String?, extras: Bundle?) {
                    handleSelection(mediaId.orEmpty())
                }

                override fun onPlay() {
                    updateNowPlaying("Mokka Kokpit", "Menüden bir hızlı işlem seçin")
                }

                override fun onPause() {
                    updatePlaybackState(PlaybackState.STATE_PAUSED)
                }
            })

            setPlaybackState(buildPlaybackState(PlaybackState.STATE_PAUSED))
            setMetadata(
                MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, "Mokka Kokpit")
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, "2024 Opel Mokka")
                    .putString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE, "Hızlı işlemler için Gözat sekmesini açın")
                    .build()
            )
            isActive = true
        }

        sessionToken = mediaSession.sessionToken
    }

    override fun onDestroy() {
        mediaSession.isActive = false
        mediaSession.release()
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
            ROOT_ID -> mutableListOf(
                browsableItem(FOLDER_ACTIONS, "Hızlı Sürüş İşlemleri", "Servis, yakıt, şarj ve yol yardım"),
                browsableItem(FOLDER_SPECS, "2024 Mokka Referans Bilgileri", "Lastik basıncı ve bakım aralığı"),
                playableItem(ID_OPEN_PHONE, "Telefonda Tam Kokpiti Aç", "GPS hız göstergesi ve tüketim günlüğü")
            )

            FOLDER_ACTIONS -> mutableListOf(
                playableItem(ID_SERVICE, "Opel Yetkili Servis", "En yakın servisi haritada aç"),
                playableItem(ID_FUEL, "En Yakın Akaryakıt", "Haritada ara ve rota başlat"),
                playableItem(ID_CHARGE, "En Yakın Şarj İstasyonu", "Mokka Elektrik için şarj noktaları"),
                playableItem(ID_ASSIST, "Opel Yol Yardım (444 67 35)", "Telefon aramasını başlat"),
                playableItem(ID_EMERGENCY, "Acil Çağrı (112)", "Acil arama ekranını aç")
            )

            FOLDER_SPECS -> mutableListOf(
                playableItem(ID_SPEC_TIRES, "Lastik Basınç Referansı", "Soğuk: Ön 2.4 bar · Arka 2.2 bar"),
                playableItem(ID_SPEC_SERVICE, "Periyodik Bakım Aralığı", "Her 15.000 km veya 12 ayda bir"),
                playableItem(ID_SPEC_OIL, "Bakım Kontrol Notu", "Kapı içi etiket ve servis kitapçığını doğrulayın")
            )

            else -> mutableListOf()
        }

        result.sendResult(items)
    }

    private fun handleSelection(id: String) {
        when (id) {
            ID_SERVICE -> {
                updateNowPlaying("Opel Yetkili Servis", "Haritada aranıyor...")
                launchIntent(Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=${Uri.encode("Opel Yetkili Servis")}")))
            }
            ID_FUEL -> {
                updateNowPlaying("En Yakın Akaryakıt", "Haritada aranıyor...")
                launchIntent(Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=${Uri.encode("akaryakit istasyonu")}")))
            }
            ID_CHARGE -> {
                updateNowPlaying("En Yakın Şarj İstasyonu", "Haritada aranıyor...")
                launchIntent(Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=${Uri.encode("elektrikli arac sarj istasyonu")}")))
            }
            ID_ASSIST -> {
                updateNowPlaying("Opel Yol Yardım", "444 67 35")
                launchIntent(Intent(Intent.ACTION_DIAL, Uri.parse("tel:4446735")))
            }
            ID_EMERGENCY -> {
                updateNowPlaying("Acil Çağrı", "112")
                launchIntent(Intent(Intent.ACTION_DIAL, Uri.parse("tel:112")))
            }
            ID_OPEN_PHONE -> {
                updateNowPlaying("Mokka Kokpit", "Telefon ekranında açılıyor...")
                launchIntent(Intent(this, MainActivity::class.java))
            }
            ID_SPEC_TIRES -> updateNowPlaying("Lastik Basınç Referansı", "Ön 2.4 bar · Arka 2.2 bar (Soğuk)")
            ID_SPEC_SERVICE -> updateNowPlaying("Periyodik Bakım", "Her 15.000 km veya 12 ay")
            ID_SPEC_OIL -> updateNowPlaying("Bakım Notu", "Ruhsat ve kapı etiketini doğrulayın")
        }
        updatePlaybackState(PlaybackState.STATE_PAUSED)
    }

    private fun launchIntent(intent: Intent) {
        try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(intent)
        } catch (_: Exception) {
            // Hedef uygulama cihazda yoksa sessiz geç
        }
    }

    private fun updateNowPlaying(title: String, subtitle: String) {
        mediaSession.setMetadata(
            MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, "2024 Opel Mokka")
                .putString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE, subtitle)
                .build()
        )
    }

    private fun updatePlaybackState(state: Int) {
        mediaSession.setPlaybackState(buildPlaybackState(state))
    }

    private fun buildPlaybackState(state: Int): PlaybackState {
        return PlaybackState.Builder()
            .setActions(
                PlaybackState.ACTION_PLAY or
                    PlaybackState.ACTION_PAUSE or
                    PlaybackState.ACTION_PLAY_FROM_MEDIA_ID
            )
            .setState(state, 0L, 1.0f)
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
        private const val ID_SPEC_OIL = "spec_oil"
    }
}
