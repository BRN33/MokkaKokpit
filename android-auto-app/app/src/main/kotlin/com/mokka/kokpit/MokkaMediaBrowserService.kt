package com.mokka.kokpit

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.media.MediaDescription
import android.media.MediaMetadata
import android.media.browse.MediaBrowser
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.service.media.MediaBrowserService
import androidx.core.content.ContextCompat
import java.util.Locale
import kotlin.math.roundToInt

/**
 * Android Auto "Bilinmeyen kaynaklar" uyumlu MediaBrowserService.
 * - Üst sekme çubuğunda yalnızca 3 net sekme (Kokpit · Yardım · Bilgi) — tekrar eden "Diğer" yok.
 * - Sekme simgeleri şeffaf tek renk vektör çizimdir (beyaz kare sorunu oluşmaz).
 * - Her sekmede 4 sade kart bulunur; tek satırda kesilmeden görünür.
 * - Oynatılıyor ekranında yüksek kontrastlı hız kadranı ve yol üzerinde ilerleyen araç göstergesi çizer.
 */
class MokkaMediaBrowserService : MediaBrowserService() {

    private lateinit var mediaSession: MediaSession
    private var locationManager: LocationManager? = null
    private var mokkaArtBitmap: Bitmap? = null
    private var gaugeBitmap: Bitmap? = null
    private var gaugeCanvas: Canvas? = null
    private val tileIconCache = mutableMapOf<String, Bitmap>()
    private val tabIconCache = mutableMapOf<String, Bitmap>()

    private val handler = Handler(Looper.getMainLooper())
    private var isTracking = false
    private var startTimeMs = 0L
    private var lastLocation: Location? = null
    private var currentSpeedKmh = 0
    private var maxSpeedKmh = 0
    private var currentHeading: Float? = null
    private var currentAltitudeM: Int? = null
    private var tripDistanceKm = 0.0
    private var roadPhase = 0f
    private var lastMetadataPushMs = 0L

    private val clockRunnable = object : Runnable {
        override fun run() {
            if (!isTracking) return
            if (currentSpeedKmh > 0) {
                roadPhase = (roadPhase + (currentSpeedKmh / 140f).coerceIn(0.08f, 0.45f)) % 1f
            }
            pushLiveDashboard()
            handler.postDelayed(this, 1000L)
        }
    }

    private val locationListener = object : LocationListener {
        override fun onLocationChanged(location: Location) {
            if (!isTracking) return

            val speedKmh = if (location.hasSpeed() && location.speed > 0f) {
                (location.speed * 3.6f).roundToInt()
            } else {
                0
            }

            currentSpeedKmh = speedKmh
            if (speedKmh > maxSpeedKmh) maxSpeedKmh = speedKmh

            if (location.hasBearing()) {
                currentHeading = location.bearing
            }
            if (location.hasAltitude()) {
                currentAltitudeM = location.altitude.roundToInt()
            }

            lastLocation?.let { prev ->
                val meters = prev.distanceTo(location)
                if (meters in 8f..1500f) {
                    tripDistanceKm += meters / 1000.0
                    roadPhase = (roadPhase + (meters / 120f).coerceIn(0.05f, 0.35f)) % 1f
                    lastLocation = location
                }
            } ?: run {
                lastLocation = location
            }

            val now = System.currentTimeMillis()
            if (now - lastMetadataPushMs >= 800L) {
                pushLiveDashboard()
            }
        }

        override fun onProviderDisabled(provider: String) {
            if (isTracking) {
                updateNowPlaying(
                    "GPS Kapalı",
                    "Konumu Açın · Mokka Kokpit",
                    "Canlı hız için telefon konum servisini açın",
                    mokkaArtBitmap
                )
            }
        }

        @Deprecated("Deprecated in Java")
        override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {
            // Android 10+ uyumu
        }
    }

    override fun onCreate() {
        super.onCreate()

        locationManager = getSystemService(Context.LOCATION_SERVICE) as? LocationManager
        mokkaArtBitmap = loadMokkaArt()
        gaugeBitmap = Bitmap.createBitmap(512, 512, Bitmap.Config.RGB_565)
        gaugeCanvas = gaugeBitmap?.let { Canvas(it) }

        mediaSession = MediaSession(this, "MokkaKokpitMediaSession").apply {
            setCallback(object : MediaSession.Callback() {
                override fun onPlayFromMediaId(mediaId: String?, extras: Bundle?) {
                    handleSelection(mediaId.orEmpty())
                }

                override fun onPlay() {
                    startLiveTracking()
                }

                override fun onPause() {
                    stopLiveTracking()
                }

                override fun onSkipToNext() {
                    resetTripStats()
                }
            })

            setPlaybackState(buildPlaybackState(PlaybackState.STATE_PAUSED))
            setMetadata(
                buildMetadata(
                    "2024 Opel Mokka",
                    "Canlı GPS için Oynat'a basın",
                    "Ön 2.4 · Arka 2.2 bar · Bakım 15.000 km",
                    mokkaArtBitmap
                )
            )
            setExtras(buildContentStyleExtras())
            isActive = true
        }

        sessionToken = mediaSession.sessionToken

        if (ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.ACCESS_FINE_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
        ) {
            handler.post {
                try {
                    startLiveTracking()
                } catch (_: Exception) {
                    // Araç yeniden bağlanırken servisin düşmesini önle
                }
            }
        }
    }

    override fun onDestroy() {
        stopLiveTracking()
        mediaSession.isActive = false
        mediaSession.release()
        mokkaArtBitmap?.recycle()
        mokkaArtBitmap = null
        gaugeBitmap?.recycle()
        gaugeBitmap = null
        gaugeCanvas = null
        tileIconCache.values.forEach { if (!it.isRecycled) it.recycle() }
        tileIconCache.clear()
        tabIconCache.values.forEach { if (!it.isRecycled) it.recycle() }
        tabIconCache.clear()
        super.onDestroy()
    }

    private fun buildContentStyleExtras(): Bundle {
        return Bundle().apply {
            putBoolean(CONTENT_STYLE_SUPPORTED, true)
            putInt(CONTENT_STYLE_BROWSABLE_HINT, CONTENT_STYLE_GRID_ITEM_HINT_VALUE)
            putInt(CONTENT_STYLE_PLAYABLE_HINT, CONTENT_STYLE_GRID_ITEM_HINT_VALUE)
            putInt(CONTENT_STYLE_SINGLE_ITEM_HINT, CONTENT_STYLE_GRID_ITEM_HINT_VALUE)
        }
    }

    override fun onGetRoot(
        clientPackageName: String,
        clientUid: Int,
        rootHints: Bundle?
    ): BrowserRoot {
        return BrowserRoot(ROOT_ID, buildContentStyleExtras())
    }

    override fun onLoadChildren(
        parentId: String,
        result: Result<MutableList<MediaBrowser.MediaItem>>
    ) {
        val items = when (parentId) {
            // Yalnızca 3 sekme: Android Auto "Diğer | Diğer" tekrarını önler
            ROOT_ID -> mutableListOf(
                tabItem(FOLDER_QUICK, "Kokpit", "speed"),
                tabItem(FOLDER_ACTIONS, "Yardım", "phone"),
                tabItem(FOLDER_SPECS, "Bilgi", "info")
            )

            // Her sekmede tam 4 kart: 7" Mokka ekranında tek satırda kesilmeden sığar
            FOLDER_QUICK -> mutableListOf(
                playableItem(
                    ID_LIVE_GPS,
                    if (isTracking) "$currentSpeedKmh km/sa" else "Canlı GPS",
                    if (isTracking) "Durdur" else "Hız kadranı",
                    "speed",
                    "#E11D2E"
                ),
                playableItem(ID_RESET_TRIP, "Sıfırla", "Sefer sayacı", "reset", "#3B82F6"),
                playableItem(ID_FUEL, "Akaryakıt", "İstasyon bul", "fuel", "#F59E0B"),
                playableItem(ID_OPEN_PHONE, "Kokpiti Aç", "Tam ekran", "screen", "#E5E7EB")
            )

            FOLDER_ACTIONS -> mutableListOf(
                playableItem(ID_ASSIST, "Yol Yardım", "444 67 35", "phone", "#E11D2E"),
                playableItem(ID_EMERGENCY, "Acil 112", "Hızlı arama", "alert", "#EF4444"),
                playableItem(ID_SERVICE, "Servis", "Opel yetkili", "service", "#94A3B8"),
                playableItem(ID_CHARGE, "Şarj", "EV nokta", "bolt", "#22C55E")
            )

            FOLDER_SPECS -> mutableListOf(
                playableItem(ID_SPEC_TIRES, "2.4 · 2.2", "Lastik (bar)", "tire", "#E11D2E"),
                playableItem(ID_SPEC_SERVICE, "15.000 km", "Bakım", "service", "#3B82F6"),
                playableItem(ID_SPEC_BRAKE, "2 Yılda Bir", "Fren sıvısı", "alert", "#F59E0B"),
                playableItem(ID_SPEC_TUV, "3 Yıl", "TÜVTÜRK", "info", "#94A3B8")
            )

            else -> mutableListOf()
        }

        result.sendResult(items)
    }

    private fun handleSelection(id: String) {
        when (id) {
            ID_LIVE_GPS -> if (isTracking) stopLiveTracking() else startLiveTracking()
            ID_RESET_TRIP -> resetTripStats()
            ID_SERVICE -> {
                updateNowPlaying("Opel Yetkili Servis", "Navigasyon", "Haritada aranıyor...", mokkaArtBitmap)
                launchIntent(Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=${Uri.encode("Opel Yetkili Servis")}")))
            }
            ID_FUEL -> {
                updateNowPlaying("Akaryakıt İstasyonu", "Navigasyon", "Haritada aranıyor...", mokkaArtBitmap)
                launchIntent(Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=${Uri.encode("akaryakit istasyonu")}")))
            }
            ID_CHARGE -> {
                updateNowPlaying("Şarj İstasyonu", "Navigasyon", "Haritada aranıyor...", mokkaArtBitmap)
                launchIntent(Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=${Uri.encode("elektrikli arac sarj istasyonu")}")))
            }
            ID_ASSIST -> {
                updateNowPlaying("Opel Yol Yardım", "444 67 35", "Arama başlatılıyor...", mokkaArtBitmap)
                launchIntent(Intent(Intent.ACTION_DIAL, Uri.parse("tel:4446735")))
            }
            ID_EMERGENCY -> {
                updateNowPlaying("Acil Çağrı", "112", "Acil arama ekranı açılıyor...", mokkaArtBitmap)
                launchIntent(Intent(Intent.ACTION_DIAL, Uri.parse("tel:112")))
            }
            ID_OPEN_PHONE -> {
                launchIntent(Intent(this, MainActivity::class.java))
            }
            ID_SPEC_TIRES -> updateNowPlaying("Lastik Basıncı", "Ön 2.4 · Arka 2.2 bar", "Soğuk lastik referansı", mokkaArtBitmap)
            ID_SPEC_SERVICE -> updateNowPlaying("Periyodik Bakım", "15.000 km / 12 Ay", "Yağ ve filtre değişim aralığı", mokkaArtBitmap)
            ID_SPEC_BRAKE -> updateNowPlaying("Fren Hidroliği", "2 Yılda Bir", "Balata ve hidrolik kontrolü", mokkaArtBitmap)
            ID_SPEC_TUV -> updateNowPlaying("TÜVTÜRK Muayene", "3 Yıl", "İlk muayene periyodu", mokkaArtBitmap)
        }
    }

    @SuppressLint("MissingPermission")
    private fun startLiveTracking() {
        val hasPermission = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED

        if (!hasPermission) {
            isTracking = false
            updatePlaybackState(PlaybackState.STATE_PAUSED)
            updateNowPlaying(
                "Konum İzni Gerekli",
                "Telefonda Mokka Kokpit'i açın",
                "Konum izni verip tekrar Oynat'a basın",
                mokkaArtBitmap
            )
            return
        }

        val lm = locationManager ?: return
        isTracking = true
        if (startTimeMs == 0L) {
            startTimeMs = System.currentTimeMillis()
        }

        try {
            if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 1f, locationListener, Looper.getMainLooper())
            }
            if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 2500L, 5f, locationListener, Looper.getMainLooper())
            }
        } catch (_: Exception) {
            // Sağlayıcı hatasında devam et
        }

        updatePlaybackState(PlaybackState.STATE_PLAYING)
        pushLiveDashboard()
        handler.removeCallbacks(clockRunnable)
        handler.postDelayed(clockRunnable, 1000L)
        notifyChildrenChanged(FOLDER_QUICK)
    }

    private fun stopLiveTracking() {
        isTracking = false
        handler.removeCallbacks(clockRunnable)
        try {
            locationManager?.removeUpdates(locationListener)
        } catch (_: Exception) {
            // Sessiz geç
        }
        updatePlaybackState(PlaybackState.STATE_PAUSED)
        val summary = String.format(Locale("tr", "TR"), "%.1f km · Maks %d km/sa", tripDistanceKm, maxSpeedKmh)
        updateNowPlaying("2024 Opel Mokka", summary, "Canlı GPS durduruldu · Devam için Oynat", mokkaArtBitmap)
        notifyChildrenChanged(FOLDER_QUICK)
    }

    private fun resetTripStats() {
        tripDistanceKm = 0.0
        maxSpeedKmh = currentSpeedKmh
        lastLocation = null
        roadPhase = 0f
        startTimeMs = if (isTracking) System.currentTimeMillis() else 0L
        if (isTracking) {
            pushLiveDashboard()
        } else {
            updateNowPlaying("Sefer Sıfırlandı", "0.0 km · 00:00", "Canlı GPS için Oynat'a basın", mokkaArtBitmap)
        }
    }

    private fun pushLiveDashboard() {
        lastMetadataPushMs = System.currentTimeMillis()
        val dir = headingToTurkish(currentHeading)
        val elapsedSec = if (startTimeMs > 0L) ((System.currentTimeMillis() - startTimeMs) / 1000L).coerceAtLeast(0L) else 0L
        val timeText = formatDuration(elapsedSec)
        val distText = String.format(Locale("tr", "TR"), "%.1f km", tripDistanceKm)
        val altText = currentAltitudeM?.let { " · ${it}m" } ?: ""

        val title = "$currentSpeedKmh km/sa · $dir"
        val artist = "$distText · Maks $maxSpeedKmh · $timeText$altText"
        val subtitle = "2024 Opel Mokka · Canlı GPS"

        val liveGauge = drawSpeedometerBitmap(currentSpeedKmh, dir, distText, timeText)
        updateNowPlaying(title, artist, subtitle, liveGauge ?: mokkaArtBitmap)
    }

    private fun drawSpeedometerBitmap(
        speedKmh: Int,
        headingLabel: String,
        distText: String,
        timeText: String
    ): Bitmap? {
        val bmp = gaugeBitmap ?: return null
        if (bmp.isRecycled) return null
        val canvas = gaugeCanvas ?: return null

        val w = bmp.width.toFloat()
        val h = bmp.height.toFloat()
        val cx = w / 2f
        val cy = h / 2f - 28f
        val radius = 186f
        val isOverLimit = speedKmh > SPEED_LIMIT_KMH
        val accentColor = if (isOverLimit) Color.parseColor("#FF3B4E") else Color.parseColor("#E11D2E")

        canvas.drawColor(Color.parseColor("#090A0D"))

        val arcBounds = RectF(cx - radius, cy - radius, cx + radius, cy + radius)
        val trackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 24f
            strokeCap = Paint.Cap.ROUND
            color = Color.parseColor("#1E222B")
        }
        canvas.drawArc(arcBounds, 145f, 250f, false, trackPaint)

        val clamped = speedKmh.coerceIn(0, 200)
        if (clamped > 0) {
            val activePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                strokeWidth = 24f
                strokeCap = Paint.Cap.ROUND
                color = accentColor
            }
            val sweep = (clamped / 200f) * 250f
            canvas.drawArc(arcBounds, 145f, sweep, false, activePaint)
        }

        val speedPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = if (isOverLimit) Color.parseColor("#FF6B78") else Color.parseColor("#F4F5F7")
            textSize = 148f
            textAlign = Paint.Align.CENTER
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
        }
        canvas.drawText(speedKmh.toString(), cx, cy + 44f, speedPaint)

        val unitPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#9CA3AF")
            textSize = 30f
            textAlign = Paint.Align.CENTER
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.NORMAL)
        }
        canvas.drawText("km/sa", cx, cy + 88f, unitPaint)

        // Alt bölüm: mini yol şeridi üzerinde GPS hızına göre ilerleyen Mokka işareti
        val roadY = h - 78f
        val roadLeft = 56f
        val roadRight = w - 56f
        val roadPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#1E222B")
        }
        canvas.drawRoundRect(RectF(roadLeft, roadY - 10f, roadRight, roadY + 10f), 10f, 10f, roadPaint)

        val dashPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#4B5563")
            strokeWidth = 4f
            strokeCap = Paint.Cap.ROUND
        }
        var dx = roadLeft + 20f
        while (dx < roadRight - 24f) {
            canvas.drawLine(dx, roadY, dx + 18f, roadY, dashPaint)
            dx += 38f
        }

        val carX = roadLeft + 24f + (roadRight - roadLeft - 48f) * roadPhase.coerceIn(0f, 1f)
        val trailPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = accentColor
            strokeWidth = 6f
            strokeCap = Paint.Cap.ROUND
        }
        canvas.drawLine(roadLeft + 10f, roadY, carX, roadY, trailPaint)

        val carBody = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#F4F5F7") }
        val carRoof = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = accentColor }
        canvas.drawRoundRect(RectF(carX - 18f, roadY - 12f, carX + 18f, roadY + 12f), 8f, 8f, carBody)
        canvas.drawRoundRect(RectF(carX - 8f, roadY - 7f, carX + 10f, roadY + 7f), 4f, 4f, carRoof)

        val metaPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#D1D5DB")
            textSize = 26f
            textAlign = Paint.Align.CENTER
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
        }
        canvas.drawText("$distText · $headingLabel · $timeText", cx, h - 22f, metaPaint)

        return bmp
    }

    private fun headingToTurkish(deg: Float?): String {
        if (deg == null || deg.isNaN()) return "GPS"
        val dirs = arrayOf("K", "KD", "D", "GD", "G", "GB", "B", "KB")
        val idx = ((((deg % 360f) + 360f) % 360f) / 45f).roundToInt() % 8
        return "${dirs[idx]} ${deg.roundToInt()}°"
    }

    private fun formatDuration(totalSec: Long): String {
        val h = totalSec / 3600L
        val m = (totalSec % 3600L) / 60L
        val s = totalSec % 60L
        return if (h > 0) {
            String.format(Locale.US, "%d:%02d:%02d", h, m, s)
        } else {
            String.format(Locale.US, "%02d:%02d", m, s)
        }
    }

    private fun loadMokkaArt(): Bitmap? {
        return try {
            val opts = BitmapFactory.Options().apply {
                inSampleSize = 2
                inPreferredConfig = Bitmap.Config.RGB_565
            }
            val decoded = BitmapFactory.decodeResource(resources, R.drawable.mokka_art, opts)
                ?: return null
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

    private fun buildMetadata(
        title: String,
        artist: String,
        subtitle: String,
        art: Bitmap?
    ): MediaMetadata {
        val builder = MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
            .putString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE, subtitle)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, -1L)
        art?.let {
            builder.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, it)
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

    private fun updateNowPlaying(title: String, artist: String, subtitle: String, art: Bitmap?) {
        mediaSession.setMetadata(buildMetadata(title, artist, subtitle, art))
    }

    private fun updatePlaybackState(state: Int) {
        mediaSession.setPlaybackState(buildPlaybackState(state))
    }

    private fun buildPlaybackState(state: Int): PlaybackState {
        return PlaybackState.Builder()
            .setActions(
                PlaybackState.ACTION_PLAY or
                    PlaybackState.ACTION_PAUSE or
                    PlaybackState.ACTION_SKIP_TO_NEXT or
                    PlaybackState.ACTION_PLAY_FROM_MEDIA_ID
            )
            .setState(state, PlaybackState.PLAYBACK_POSITION_UNKNOWN, if (state == PlaybackState.STATE_PLAYING) 1.0f else 0f)
            .build()
    }

    /**
     * Android Auto üst sekmeleri simgeyi tek renk maske (tint) ile boyadığı için
     * şeffaf arka planlı sade vektör ikon çizilir (beyaz kare görünümü oluşmaz).
     */
    private fun drawTabIcon(glyph: String): Bitmap? {
        tabIconCache[glyph]?.let { if (!it.isRecycled) return it }
        return try {
            val size = 96
            val cx = size / 2f
            val cy = size / 2f
            val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bmp)
            val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                strokeWidth = 7f
                strokeCap = Paint.Cap.ROUND
                strokeJoin = Paint.Join.ROUND
                color = Color.WHITE
            }
            val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE }

            when (glyph) {
                "speed" -> {
                    val oval = RectF(cx - 32f, cy - 26f, cx + 32f, cy + 38f)
                    canvas.drawArc(oval, 150f, 240f, false, stroke)
                    canvas.drawLine(cx, cy + 6f, cx + 18f, cy - 14f, stroke)
                    canvas.drawCircle(cx, cy + 6f, 5f, fill)
                }
                "phone" -> {
                    canvas.drawRoundRect(RectF(cx - 18f, cy - 30f, cx + 18f, cy + 30f), 8f, 8f, stroke)
                    canvas.drawCircle(cx, cy + 19f, 3.5f, fill)
                }
                else -> {
                    canvas.drawCircle(cx, cy, 30f, stroke)
                    canvas.drawCircle(cx, cy - 13f, 4f, fill)
                    canvas.drawLine(cx, cy - 1f, cx, cy + 16f, stroke)
                }
            }
            tabIconCache[glyph] = bmp
            bmp
        } catch (_: Exception) {
            null
        }
    }

    private fun drawTileIcon(glyph: String, accentHex: String): Bitmap? {
        val cacheKey = "$glyph|$accentHex"
        tileIconCache[cacheKey]?.let { if (!it.isRecycled) return it }
        return try {
            val size = 256
            val cx = size / 2f
            val cy = size / 2f
            val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bmp)
            val accent = Color.parseColor(accentHex)

            val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#121419")
            }
            canvas.drawRoundRect(RectF(18f, 18f, size - 18f, size - 18f), 42f, 42f, bgPaint)

            val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                strokeWidth = 6f
                color = Color.argb(190, Color.red(accent), Color.green(accent), Color.blue(accent))
            }
            canvas.drawRoundRect(RectF(21f, 21f, size - 21f, size - 21f), 39f, 39f, borderPaint)

            val barPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = accent }
            canvas.drawRoundRect(RectF(86f, 44f, size - 86f, 52f), 4f, 4f, barPaint)

            val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                strokeWidth = 11f
                strokeCap = Paint.Cap.ROUND
                strokeJoin = Paint.Join.ROUND
                color = Color.parseColor("#F4F5F7")
            }
            val accentStroke = Paint(stroke).apply { color = accent }
            val fillWhite = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#F4F5F7") }
            val fillAccent = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = accent }

            when (glyph) {
                "speed" -> {
                    val oval = RectF(cx - 58f, cy - 42f, cx + 58f, cy + 74f)
                    canvas.drawArc(oval, 150f, 240f, false, stroke)
                    canvas.drawArc(oval, 150f, 155f, false, accentStroke)
                    canvas.drawLine(cx, cy + 16f, cx + 34f, cy - 18f, accentStroke)
                    canvas.drawCircle(cx, cy + 16f, 10f, fillWhite)
                }
                "reset" -> {
                    val oval = RectF(cx - 48f, cy - 36f, cx + 48f, cy + 60f)
                    canvas.drawArc(oval, -50f, 290f, false, stroke)
                    canvas.drawLine(cx + 32f, cy - 26f, cx + 56f, cy - 18f, accentStroke)
                    canvas.drawLine(cx + 32f, cy - 26f, cx + 38f, cy - 52f, accentStroke)
                }
                "fuel" -> {
                    canvas.drawRoundRect(RectF(cx - 38f, cy - 34f, cx + 18f, cy + 56f), 10f, 10f, stroke)
                    canvas.drawRect(RectF(cx - 24f, cy - 20f, cx + 4f, cy + 6f), fillAccent)
                    canvas.drawLine(cx + 18f, cy - 10f, cx + 38f, cy - 10f, stroke)
                    canvas.drawLine(cx + 38f, cy - 10f, cx + 38f, cy + 36f, stroke)
                    canvas.drawLine(cx - 48f, cy + 56f, cx + 28f, cy + 56f, stroke)
                }
                "service" -> {
                    canvas.drawLine(cx - 36f, cy + 44f, cx + 30f, cy - 22f, stroke)
                    canvas.drawCircle(cx + 32f, cy - 24f, 20f, stroke)
                    canvas.drawCircle(cx + 36f, cy - 28f, 9f, fillAccent)
                    canvas.drawCircle(cx - 36f, cy + 44f, 10f, fillWhite)
                }
                "phone" -> {
                    canvas.drawRoundRect(RectF(cx - 26f, cy - 38f, cx + 26f, cy + 54f), 12f, 12f, stroke)
                    canvas.drawCircle(cx, cy + 38f, 5f, fillAccent)
                    canvas.drawLine(cx - 10f, cy - 22f, cx + 10f, cy - 22f, stroke)
                }
                "screen" -> {
                    canvas.drawRoundRect(RectF(cx - 56f, cy - 26f, cx + 56f, cy + 46f), 12f, 12f, stroke)
                    canvas.drawLine(cx - 24f, cy + 62f, cx + 24f, cy + 62f, accentStroke)
                    canvas.drawLine(cx, cy + 46f, cx, cy + 62f, accentStroke)
                    canvas.drawCircle(cx - 24f, cy + 10f, 10f, fillAccent)
                    canvas.drawLine(cx + 4f, cy + 2f, cx + 34f, cy + 2f, stroke)
                    canvas.drawLine(cx + 4f, cy + 22f, cx + 24f, cy + 22f, stroke)
                }
                "bolt" -> {
                    val path = Path().apply {
                        moveTo(cx + 8f, cy - 42f)
                        lineTo(cx - 28f, cy + 14f)
                        lineTo(cx + 2f, cy + 14f)
                        lineTo(cx - 10f, cy + 58f)
                        lineTo(cx + 30f, cy - 2f)
                        lineTo(cx - 2f, cy - 2f)
                        close()
                    }
                    canvas.drawPath(path, fillAccent)
                }
                "alert" -> {
                    val path = Path().apply {
                        moveTo(cx, cy - 36f)
                        lineTo(cx + 50f, cy + 48f)
                        lineTo(cx - 50f, cy + 48f)
                        close()
                    }
                    canvas.drawPath(path, accentStroke)
                    canvas.drawLine(cx, cy - 6f, cx, cy + 22f, stroke)
                    canvas.drawCircle(cx, cy + 36f, 5f, fillWhite)
                }
                "tire" -> {
                    canvas.drawCircle(cx, cy + 12f, 48f, stroke)
                    canvas.drawCircle(cx, cy + 12f, 22f, accentStroke)
                    canvas.drawCircle(cx, cy + 12f, 7f, fillWhite)
                }
                else -> {
                    canvas.drawCircle(cx, cy + 12f, 46f, stroke)
                    canvas.drawCircle(cx, cy - 10f, 6f, fillAccent)
                    canvas.drawLine(cx, cy + 10f, cx, cy + 36f, stroke)
                }
            }

            tileIconCache[cacheKey] = bmp
            bmp
        } catch (_: Exception) {
            null
        }
    }

    private fun tabItem(id: String, title: String, glyph: String): MediaBrowser.MediaItem {
        val desc = MediaDescription.Builder()
            .setMediaId(id)
            .setTitle(title)
            .setIconBitmap(drawTabIcon(glyph))
            .build()
        return MediaBrowser.MediaItem(desc, MediaBrowser.MediaItem.FLAG_BROWSABLE)
    }

    private fun playableItem(
        id: String,
        title: String,
        subtitle: String,
        glyph: String,
        accentHex: String
    ): MediaBrowser.MediaItem {
        val desc = MediaDescription.Builder()
            .setMediaId(id)
            .setTitle(title)
            .setSubtitle(subtitle)
            .setIconBitmap(drawTileIcon(glyph, accentHex))
            .build()
        return MediaBrowser.MediaItem(desc, MediaBrowser.MediaItem.FLAG_PLAYABLE)
    }

    companion object {
        private const val SPEED_LIMIT_KMH = 130
        private const val CONTENT_STYLE_SUPPORTED = "android.media.browse.CONTENT_STYLE_SUPPORTED"
        private const val CONTENT_STYLE_BROWSABLE_HINT = "android.media.browse.CONTENT_STYLE_BROWSABLE_HINT"
        private const val CONTENT_STYLE_PLAYABLE_HINT = "android.media.browse.CONTENT_STYLE_PLAYABLE_HINT"
        private const val CONTENT_STYLE_SINGLE_ITEM_HINT = "android.media.browse.CONTENT_STYLE_SINGLE_ITEM_HINT"
        private const val CONTENT_STYLE_GRID_ITEM_HINT_VALUE = 2
        private const val ROOT_ID = "mokka_root"
        private const val FOLDER_QUICK = "folder_quick"
        private const val FOLDER_ACTIONS = "folder_actions"
        private const val FOLDER_SPECS = "folder_specs"
        private const val ID_LIVE_GPS = "action_live_gps"
        private const val ID_RESET_TRIP = "action_reset_trip"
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
