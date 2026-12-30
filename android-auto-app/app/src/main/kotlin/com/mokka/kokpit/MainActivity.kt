package com.mokka.kokpit

import android.Manifest
import android.annotation.SuppressLint
import android.app.UiModeManager
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.LocationManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.WindowManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.MimeTypeMap
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import kotlin.math.abs
import kotlin.math.sqrt

class MainActivity : AppCompatActivity(), SensorEventListener {

    private lateinit var webView: WebView
    private var pendingGeoOrigin: String? = null
    private var pendingGeoCallback: GeolocationPermissions.Callback? = null
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var telsizManager: NearbyTelsizManager? = null
    private var fellBackToOffline = false
    private var askedInitialBluetooth = false
    private var isImmersive = true
    private var isUpdating = false

    private var sensorManager: SensorManager? = null
    private var accelSensor: Sensor? = null
    private var isLinearAccel = false
    @Volatile
    private var latestAccelG: Double = -1.0

    private val ioExecutor = Executors.newSingleThreadExecutor()
    private var receiverRegistered = false

    private val systemStateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            emitSystemStateEvent()
        }
    }

    private val locationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { results ->
            val granted = results[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
                results[Manifest.permission.ACCESS_COARSE_LOCATION] == true
            pendingGeoCallback?.invoke(pendingGeoOrigin, granted, false)
            pendingGeoOrigin = null
            pendingGeoCallback = null
            val detail = JSONObject()
                .put("granted", granted)
                .put("providerEnabled", isDeviceLocationEnabled())
                .toString()
            webView.post {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('mokka-location-permission-updated',{detail:$detail}));",
                    null
                )
            }
            if (!askedInitialBluetooth) {
                requestBluetoothPermissionsIfMissing()
            }
        }

    private val bluetoothPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
            webView.post {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new Event('mokka-bt-permission-updated'));",
                    null
                )
            }
        }

    private val fileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = filePathCallback
            filePathCallback = null
            if (callback == null) return@registerForActivityResult
            val uris = try {
                WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
            } catch (_: Exception) {
                null
            }
            callback.onReceiveValue(uris)
        }

    private val telsizPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
            val state = telsizManager?.getStateJson() ?: JSONObject()
            emitTelsizEvent(state)
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Sürüş sırasında ekranı açık tut ve 7 inç tam ekran uyumu
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        applyImmersiveMode(true)

        // Gerçek ivme sensörü (varsa yerçekimsiz lineer ivme, yoksa ivmeölçer)
        sensorManager = getSystemService(Context.SENSOR_SERVICE) as? SensorManager
        val linear = sensorManager?.getDefaultSensor(Sensor.TYPE_LINEAR_ACCELERATION)
        if (linear != null) {
            accelSensor = linear
            isLinearAccel = true
        } else {
            accelSensor = sensorManager?.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
            isLinearAccel = false
        }

        // İnternetsiz P2P Konvoy Telsizi (Google Nearby Connections)
        telsizManager = NearbyTelsizManager(this) { payload ->
            emitTelsizEvent(payload)
        }

        // Uygulama açılışında konum ve ardından Bluetooth izinlerini sırayla iste
        requestInitialPermissions()

        webView = WebView(this).apply {
            setBackgroundColor(ContextCompat.getColor(this@MainActivity, R.color.obsidian))
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                setGeolocationEnabled(true)
                mediaPlaybackRequiresUserGesture = false
                cacheMode = WebSettings.LOAD_DEFAULT
                useWideViewPort = true
                loadWithOverviewMode = false
                // Araç ekranı ve sistem yazı boyutu büyümesini engelle (tutarlı kompakt ölçek)
                textZoom = 100
                setSupportZoom(false)
                builtInZoomControls = false
                displayZoomControls = false
                // Güvenlik sertleştirmesi: yerel dosya ve karışık içerik erişimi kapalı
                allowFileAccess = false
                allowContentAccess = false
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            }

            addJavascriptInterface(AndroidBridge(), "AndroidBridge")

            webChromeClient = object : WebChromeClient() {
                override fun onGeolocationPermissionsShowPrompt(
                    origin: String?,
                    callback: GeolocationPermissions.Callback?
                ) {
                    val hasFine = ContextCompat.checkSelfPermission(
                        this@MainActivity,
                        Manifest.permission.ACCESS_FINE_LOCATION
                    ) == PackageManager.PERMISSION_GRANTED
                    if (hasFine) {
                        callback?.invoke(origin, true, false)
                    } else {
                        pendingGeoOrigin = origin
                        pendingGeoCallback = callback
                        locationPermissionLauncher.launch(
                            arrayOf(
                                Manifest.permission.ACCESS_FINE_LOCATION,
                                Manifest.permission.ACCESS_COARSE_LOCATION
                            )
                        )
                    }
                }

                override fun onShowFileChooser(
                    view: WebView?,
                    callback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?
                ): Boolean {
                    filePathCallback?.onReceiveValue(null)
                    filePathCallback = callback

                    val acceptTypes = fileChooserParams?.acceptTypes.orEmpty()
                    val wantsImage = acceptTypes.any { it.contains("image", ignoreCase = true) }

                    val intent = if (wantsImage) {
                        Intent(Intent.ACTION_GET_CONTENT).apply {
                            addCategory(Intent.CATEGORY_OPENABLE)
                            type = "image/*"
                            putExtra(
                                Intent.EXTRA_MIME_TYPES,
                                arrayOf("image/jpeg", "image/png", "image/webp")
                            )
                        }
                    } else {
                        try {
                            fileChooserParams?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                                addCategory(Intent.CATEGORY_OPENABLE)
                                type = "*/*"
                            }
                        } catch (_: Exception) {
                            Intent(Intent.ACTION_GET_CONTENT).apply {
                                addCategory(Intent.CATEGORY_OPENABLE)
                                type = "*/*"
                            }
                        }
                    }

                    return try {
                        fileChooserLauncher.launch(Intent.createChooser(intent, "Dosya Seç"))
                        true
                    } catch (_: Exception) {
                        filePathCallback?.onReceiveValue(null)
                        filePathCallback = null
                        false
                    }
                }
            }

            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView?,
                    request: WebResourceRequest?
                ): WebResourceResponse? {
                    val uri = request?.url ?: return null
                    if (uri.host == ASSET_HOST) {
                        val rawPath = uri.path.orEmpty().trimStart('/')
                        if (rawPath.contains("..")) return null
                        val assetPath = if (rawPath.isEmpty()) "www/index.html" else "www/$rawPath"
                        return try {
                            val stream = assets.open(assetPath)
                            val mime = guessMimeType(assetPath)
                            WebResourceResponse(mime, "UTF-8", stream)
                        } catch (_: IOException) {
                            try {
                                WebResourceResponse(
                                    "text/html",
                                    "UTF-8",
                                    assets.open("www/index.html")
                                )
                            } catch (_: IOException) {
                                null
                            }
                        }
                    }
                    return super.shouldInterceptRequest(view, request)
                }

                override fun onReceivedError(
                    view: WebView?,
                    request: WebResourceRequest?,
                    error: WebResourceError?
                ) {
                    super.onReceivedError(view, request, error)
                    if (request?.isForMainFrame == true &&
                        request.url?.host == LIVE_HOST &&
                        !fellBackToOffline
                    ) {
                        fellBackToOffline = true
                        view?.loadUrl(OFFLINE_URL)
                    }
                }

                override fun onReceivedHttpError(
                    view: WebView?,
                    request: WebResourceRequest?,
                    errorResponse: WebResourceResponse?
                ) {
                    super.onReceivedHttpError(view, request, errorResponse)
                    val code = errorResponse?.statusCode ?: 200
                    if (request?.isForMainFrame == true &&
                        request.url?.host == LIVE_HOST &&
                        code >= 400 &&
                        !fellBackToOffline
                    ) {
                        fellBackToOffline = true
                        view?.loadUrl(OFFLINE_URL)
                    }
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    emitDisplayModeEvent()
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    val uri = request?.url ?: return false
                    if (uri.host == ASSET_HOST || uri.host == LIVE_HOST) return false

                    val scheme = uri.scheme.orEmpty().lowercase()
                    if (scheme in ALLOWED_EXTERNAL_SCHEMES) {
                        return try {
                            startActivity(Intent(Intent.ACTION_VIEW, uri))
                            true
                        } catch (_: Exception) {
                            true
                        }
                    }
                    // Tehlikeli şemaları (javascript:, file:, content:, intent:) engelle
                    return true
                }
            }
        }

        setContentView(webView)
        val verCode = getCurrentVersionCode()
        clearWebCacheIfUpdated(verCode)
        if (isNetworkAvailable()) {
            webView.loadUrl("$LIVE_URL?v=$verCode")
        } else {
            fellBackToOffline = true
            webView.loadUrl(OFFLINE_URL)
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })
    }

    override fun onResume() {
        super.onResume()
        applyImmersiveMode(isImmersive)
        accelSensor?.let {
            sensorManager?.registerListener(this, it, SensorManager.SENSOR_DELAY_UI)
        }
        registerSystemStateReceiver()
        emitSystemStateEvent()
        emitDisplayModeEvent()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        applyImmersiveMode(isImmersive)
        emitDisplayModeEvent()
    }

    override fun onPause() {
        unregisterSystemStateReceiver()
        sensorManager?.unregisterListener(this)
        super.onPause()
    }

    override fun onDestroy() {
        unregisterSystemStateReceiver()
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
        telsizManager?.release()
        telsizManager = null
        ioExecutor.shutdownNow()
        super.onDestroy()
    }

    private fun registerSystemStateReceiver() {
        if (receiverRegistered) return
        try {
            val filter = IntentFilter().apply {
                addAction(LocationManager.PROVIDERS_CHANGED_ACTION)
                addAction(BluetoothAdapter.ACTION_STATE_CHANGED)
                addAction(WifiManager.WIFI_STATE_CHANGED_ACTION)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                registerReceiver(systemStateReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
            } else {
                registerReceiver(systemStateReceiver, filter)
            }
            receiverRegistered = true
        } catch (_: Exception) {
            receiverRegistered = false
        }
    }

    private fun unregisterSystemStateReceiver() {
        if (!receiverRegistered) return
        try {
            unregisterReceiver(systemStateReceiver)
        } catch (_: Exception) {
            // Zaten kaldırılmış olabilir
        } finally {
            receiverRegistered = false
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) applyImmersiveMode(isImmersive)
    }

    override fun onSensorChanged(event: SensorEvent?) {
        val v = event?.values ?: return
        if (v.size < 3) return
        val magMs2 = sqrt((v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).toDouble())
        val g = if (isLinearAccel) magMs2 / 9.81 else abs(magMs2 - 9.81) / 9.81
        latestAccelG = ((g * 100.0).toInt()) / 100.0
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {
        // Gereksiz
    }

    private fun applyImmersiveMode(hideBars: Boolean) {
        isImmersive = hideBars
        try {
            WindowCompat.setDecorFitsSystemWindows(window, !hideBars)
            val controller = WindowCompat.getInsetsController(window, window.decorView)
            if (hideBars) {
                controller.systemBarsBehavior =
                    WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                controller.hide(WindowInsetsCompat.Type.systemBars())
            } else {
                controller.show(WindowInsetsCompat.Type.systemBars())
            }
        } catch (_: Exception) {
            // Eski sürümlerde sessiz geç
        }
    }

    private fun requestInitialPermissions() {
        val missing = mutableListOf<String>()
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION)
            != PackageManager.PERMISSION_GRANTED
        ) {
            missing.add(Manifest.permission.ACCESS_FINE_LOCATION)
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION)
            != PackageManager.PERMISSION_GRANTED
        ) {
            missing.add(Manifest.permission.ACCESS_COARSE_LOCATION)
        }
        if (missing.isNotEmpty()) {
            locationPermissionLauncher.launch(missing.toTypedArray())
        } else {
            requestBluetoothPermissionsIfMissing()
        }
    }

    private fun requestBluetoothPermissionsIfMissing() {
        if (askedInitialBluetooth) return
        askedInitialBluetooth = true
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val btMissing = mutableListOf<String>()
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT)
                != PackageManager.PERMISSION_GRANTED
            ) {
                btMissing.add(Manifest.permission.BLUETOOTH_CONNECT)
            }
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_SCAN)
                != PackageManager.PERMISSION_GRANTED
            ) {
                btMissing.add(Manifest.permission.BLUETOOTH_SCAN)
            }
            if (btMissing.isNotEmpty()) {
                bluetoothPermissionLauncher.launch(btMissing.toTypedArray())
            }
        }
    }

    private fun isNetworkAvailable(): Boolean {
        return try {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                ?: return false
            val network = cm.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(network) ?: return false
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        } catch (_: Exception) {
            false
        }
    }

    private fun isDeviceLocationEnabled(): Boolean {
        return try {
            val lm = getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return false
            lm.isProviderEnabled(LocationManager.GPS_PROVIDER) ||
                lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
        } catch (_: Exception) {
            false
        }
    }

    private fun hasBluetoothConnectPermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.BLUETOOTH_CONNECT
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    private fun emitUpdateEvent(payload: JSONObject) {
        val safeJson = payload.toString()
            .replace("\u2028", "\\u2028")
            .replace("\u2029", "\\u2029")
        runOnUiThread {
            if (!isFinishing && !isDestroyed) {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('mokka-update-status',{detail:$safeJson}));",
                    null
                )
            }
        }
    }

    private fun emitTelsizEvent(payload: JSONObject) {
        val safeJson = payload.toString()
            .replace("\u2028", "\\u2028")
            .replace("\u2029", "\\u2029")
        runOnUiThread {
            if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('mokka-telsiz-event',{detail:$safeJson}));",
                    null
                )
            }
        }
    }

    private fun isDeviceWifiEnabled(): Boolean {
        return try {
            val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
            wm?.isWifiEnabled == true
        } catch (_: Exception) {
            false
        }
    }

    private fun isDeviceBluetoothEnabled(): Boolean {
        return try {
            val manager = getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
            manager?.adapter?.isEnabled == true
        } catch (_: SecurityException) {
            false
        } catch (_: Exception) {
            false
        }
    }

    private fun hasLocationPermissionGranted(): Boolean {
        return ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.ACCESS_COARSE_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
    }

    private fun getSystemStateJsonObj(): JSONObject {
        return JSONObject()
            .put("locationEnabled", isDeviceLocationEnabled())
            .put("locationPermission", hasLocationPermissionGranted())
            .put("bluetoothEnabled", isDeviceBluetoothEnabled())
            .put("wifiEnabled", isDeviceWifiEnabled())
    }

    private fun emitSystemStateEvent() {
        val safeJson = getSystemStateJsonObj().toString()
        runOnUiThread {
            if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('mokka-system-state-updated',{detail:$safeJson}));",
                    null
                )
            }
        }
    }

    private fun isRunningOnCarDisplay(): Boolean {
        return try {
            val uiModeMgr = getSystemService(Context.UI_MODE_SERVICE) as? UiModeManager
            val isCarMode = uiModeMgr?.currentModeType == Configuration.UI_MODE_TYPE_CAR
            val cfg = resources.configuration
            val isShortLandscape = cfg.orientation == Configuration.ORIENTATION_LANDSCAPE &&
                cfg.screenHeightDp in 1..600
            isCarMode || isShortLandscape
        } catch (_: Exception) {
            false
        }
    }

    private fun emitDisplayModeEvent() {
        val isCar = isRunningOnCarDisplay()
        val payload = JSONObject().put("isCarDisplay", isCar).toString()
        runOnUiThread {
            if (!isFinishing && !isDestroyed && ::webView.isInitialized) {
                webView.evaluateJavascript(
                    "document.documentElement.dataset.carDisplay='${if (isCar) "true" else "false"}';" +
                        "window.dispatchEvent(new CustomEvent('mokka-display-mode',{detail:$payload}));",
                    null
                )
            }
        }
    }

    private fun isAllowedUpdateUrl(rawUrl: String): Boolean {
        return try {
            val uri = Uri.parse(rawUrl)
            val scheme = uri.scheme?.lowercase() ?: return false
            val host = uri.host?.lowercase() ?: return false
            scheme == "https" && ALLOWED_UPDATE_HOSTS.any { host == it || host.endsWith(".$it") }
        } catch (_: Exception) {
            false
        }
    }

    private fun openSafeHttpsConnection(initialUrl: String): HttpURLConnection {
        var currentUrl = initialUrl
        var redirects = 0
        while (redirects < 5) {
            if (!isAllowedUpdateUrl(currentUrl)) {
                throw SecurityException("İzin verilmeyen güncelleme adresi.")
            }
            val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = 10_000
                readTimeout = 20_000
                requestMethod = "GET"
                setRequestProperty("Accept", "application/vnd.github+json")
                setRequestProperty("User-Agent", "MokkaKokpit-Android")
            }
            val code = conn.responseCode
            if (code in 300..399) {
                val location = conn.getHeaderField("Location")
                conn.disconnect()
                if (location.isNullOrBlank()) throw IOException("Geçersiz yönlendirme.")
                currentUrl = URL(URL(currentUrl), location).toString()
                redirects++
                continue
            }
            return conn
        }
        throw IOException("Çok fazla yönlendirme.")
    }

    private fun parseVersionParts(raw: String): IntArray {
        val cleaned = raw.trim().removePrefix("v").removePrefix("V")
            .substringBefore('-')
            .substringBefore('+')
        val parts = cleaned.split('.')
        return IntArray(3) { idx ->
            parts.getOrNull(idx)?.filter { it.isDigit() }?.toIntOrNull() ?: 0
        }
    }

    private fun isVersionNewer(remoteTag: String, localVersion: String): Boolean {
        val r = parseVersionParts(remoteTag)
        val l = parseVersionParts(localVersion)
        for (i in 0 until 3) {
            if (r[i] != l[i]) return r[i] > l[i]
        }
        return false
    }

    private fun getCurrentVersionName(): String {
        return try {
            val info = packageManager.getPackageInfo(packageName, 0)
            info.versionName ?: "1.8.3"
        } catch (_: Exception) {
            "1.8.3"
        }
    }

    @Suppress("DEPRECATION")
    private fun getCurrentVersionCode(): Long {
        return try {
            val info = packageManager.getPackageInfo(packageName, 0)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                info.longVersionCode
            } else {
                info.versionCode.toLong()
            }
        } catch (_: Exception) {
            15L
        }
    }

    private fun clearWebCacheIfUpdated(currentVerCode: Long) {
        try {
            val prefs = getSharedPreferences("mokka_app_meta", Context.MODE_PRIVATE)
            val savedVer = prefs.getLong("last_version_code", -1L)
            if (savedVer != currentVerCode) {
                // Eski arayüz dosyalarını temizle, localStorage araç verilerini koru
                webView.clearCache(true)
                prefs.edit().putLong("last_version_code", currentVerCode).apply()
            }
        } catch (_: Exception) {
            // Sessiz geç
        }
    }

    private fun installApkFile(apkFile: File) {
        val apkUri = FileProvider.getUriForFile(
            this,
            "$packageName.fileprovider",
            apkFile
        )
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(apkUri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        startActivity(intent)
    }

    inner class AndroidBridge {

        @JavascriptInterface
        fun isNativeAndroid(): Boolean = true

        @JavascriptInterface
        fun getAppVersion(): String = getCurrentVersionName()

        @JavascriptInterface
        fun isLocationEnabled(): Boolean = isDeviceLocationEnabled()

        @JavascriptInterface
        fun openLocationSettings() {
            runOnUiThread {
                try {
                    startActivity(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS))
                } catch (_: Exception) {
                    try {
                        startActivity(Intent(Settings.ACTION_SETTINGS))
                    } catch (_: Exception) {
                        // Sessiz geç
                    }
                }
            }
        }

        @JavascriptInterface
        fun isFullscreen(): Boolean = isImmersive

        @JavascriptInterface
        fun toggleFullscreen(): Boolean {
            val next = !isImmersive
            runOnUiThread { applyImmersiveMode(next) }
            return next
        }

        @JavascriptInterface
        fun setFullscreen(enable: Boolean) {
            runOnUiThread { applyImmersiveMode(enable) }
        }

        @JavascriptInterface
        fun getDeviceTelemetryJson(): String {
            val obj = JSONObject()
            try {
                val batteryIntent = registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
                if (batteryIntent != null) {
                    val level = batteryIntent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
                    val scale = batteryIntent.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
                    if (level >= 0 && scale > 0) {
                        obj.put("batteryPct", ((level * 100f) / scale).toInt())
                    }
                    val status = batteryIntent.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
                    val charging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
                        status == BatteryManager.BATTERY_STATUS_FULL
                    obj.put("isCharging", charging)
                }
            } catch (_: Exception) {
                // Pil bilgisi okunamadı
            }

            if (latestAccelG >= 0.0) {
                obj.put("accelG", latestAccelG)
            }

            try {
                if (hasBluetoothConnectPermission()) {
                    val manager = getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
                    val adapter = manager?.adapter
                    if (adapter != null && adapter.isEnabled) {
                        obj.put("pairedBtCount", adapter.bondedDevices?.size ?: 0)
                    }
                }
            } catch (_: SecurityException) {
                // İzin yok
            } catch (_: Exception) {
                // Sessiz geç
            }
            return obj.toString()
        }

        @JavascriptInterface
        fun isOfflineFallback(): Boolean = fellBackToOffline

        @JavascriptInterface
        fun checkForUpdate() {
            val currentVer = getCurrentVersionName()
            emitUpdateEvent(
                JSONObject()
                    .put("state", "checking")
                    .put("currentVersion", currentVer)
            )
            ioExecutor.execute {
                var conn: HttpURLConnection? = null
                try {
                    conn = openSafeHttpsConnection(LATEST_RELEASE_API)
                    val code = conn.responseCode
                    if (code !in 200..299) {
                        throw IOException("GitHub API HTTP $code")
                    }
                    val bodyText = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
                    val json = JSONObject(bodyText)
                    val tagName = json.optString("tag_name", "")
                    val releaseName = json.optString("name", tagName)
                    val releaseNotes = json.optString("body", "").take(280)
                    val assets = json.optJSONArray("assets") ?: JSONArray()

                    var downloadUrl = ""
                    for (i in 0 until assets.length()) {
                        val asset = assets.optJSONObject(i) ?: continue
                        val name = asset.optString("name", "")
                        if (name.endsWith(".apk", ignoreCase = true)) {
                            val candidate = asset.optString("browser_download_url", "")
                            if (isAllowedUpdateUrl(candidate)) {
                                downloadUrl = candidate
                                break
                            }
                        }
                    }

                    val hasUpdate = downloadUrl.isNotBlank() && isVersionNewer(tagName, currentVer)
                    emitUpdateEvent(
                        JSONObject()
                            .put("state", if (hasUpdate) "available" else "uptodate")
                            .put("currentVersion", currentVer)
                            .put("latestVersion", tagName)
                            .put("releaseName", releaseName)
                            .put("notes", releaseNotes)
                            .put("downloadUrl", if (hasUpdate) downloadUrl else "")
                    )
                } catch (_: Exception) {
                    emitUpdateEvent(
                        JSONObject()
                            .put("state", "error")
                            .put("currentVersion", currentVer)
                            .put("message", "Güncelleme kontrol edilemedi. İnternet bağlantınızı kontrol edin.")
                    )
                } finally {
                    conn?.disconnect()
                }
            }
        }

        @JavascriptInterface
        fun downloadAndInstallUpdate(downloadUrl: String) {
            if (isUpdating) return
            if (!isAllowedUpdateUrl(downloadUrl)) {
                emitUpdateEvent(
                    JSONObject()
                        .put("state", "error")
                        .put("message", "Güvenlik nedeniyle bu indirme adresi reddedildi.")
                )
                return
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
                emitUpdateEvent(
                    JSONObject()
                        .put("state", "permission_required")
                        .put("message", "Otomatik güncelleme için 'Bilinmeyen uygulamaları yükle' iznini açıp tekrar deneyin.")
                )
                runOnUiThread {
                    try {
                        val intent = Intent(
                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:$packageName")
                        )
                        startActivity(intent)
                    } catch (_: Exception) {
                        // Sessiz geç
                    }
                }
                return
            }

            isUpdating = true
            emitUpdateEvent(
                JSONObject()
                    .put("state", "downloading")
                    .put("progress", 0)
            )

            ioExecutor.execute {
                var conn: HttpURLConnection? = null
                try {
                    val updatesDir = File(cacheDir, "updates")
                    if (!updatesDir.exists()) updatesDir.mkdirs()
                    val apkFile = File(updatesDir, "MokkaKokpit.apk")
                    val tempFile = File(updatesDir, "MokkaKokpit.apk.part")
                    if (tempFile.exists()) tempFile.delete()

                    conn = openSafeHttpsConnection(downloadUrl)
                    val code = conn.responseCode
                    if (code !in 200..299) {
                        throw IOException("İndirme hatası: HTTP $code")
                    }

                    val totalBytes = conn.contentLengthLong
                    if (totalBytes > MAX_APK_BYTES) {
                        throw SecurityException("APK boyutu sınırı aşıyor.")
                    }

                    var downloaded = 0L
                    var lastReportedPct = -1
                    conn.inputStream.use { input ->
                        FileOutputStream(tempFile).use { output ->
                            val buffer = ByteArray(16 * 1024)
                            while (true) {
                                val read = input.read(buffer)
                                if (read <= 0) break
                                downloaded += read
                                if (downloaded > MAX_APK_BYTES) {
                                    throw SecurityException("APK boyutu sınırı aşıyor.")
                                }
                                output.write(buffer, 0, read)
                                if (totalBytes > 0L) {
                                    val pct = ((downloaded * 100L) / totalBytes).toInt().coerceIn(0, 100)
                                    if (pct != lastReportedPct && (pct - lastReportedPct >= 4 || pct == 100)) {
                                        lastReportedPct = pct
                                        emitUpdateEvent(
                                            JSONObject()
                                                .put("state", "downloading")
                                                .put("progress", pct)
                                        )
                                    }
                                }
                            }
                            output.flush()
                        }
                    }

                    // APK bütünlük kontrolü: boyut + ZIP/PK sihirli baytları + paket adı eşleşmesi
                    if (tempFile.length() < 100_000L) {
                        throw IOException("İndirilen APK dosyası geçersiz.")
                    }
                    val header = ByteArray(2)
                    tempFile.inputStream().use { it.read(header) }
                    if (header[0] != 0x50.toByte() || header[1] != 0x4B.toByte()) {
                        throw SecurityException("İndirilen dosya geçerli bir APK değil.")
                    }

                    val archiveInfo = packageManager.getPackageArchiveInfo(tempFile.absolutePath, 0)
                    if (archiveInfo == null || archiveInfo.packageName != packageName) {
                        throw SecurityException("İndirilen APK paket adı uyuşmuyor.")
                    }

                    if (apkFile.exists()) apkFile.delete()
                    if (!tempFile.renameTo(apkFile)) {
                        tempFile.copyTo(apkFile, overwrite = true)
                        tempFile.delete()
                    }

                    emitUpdateEvent(JSONObject().put("state", "installing"))
                    runOnUiThread {
                        try {
                            installApkFile(apkFile)
                        } catch (_: Exception) {
                            emitUpdateEvent(
                                JSONObject()
                                    .put("state", "error")
                                    .put("message", "Yükleyici başlatılamadı. Releases sayfasından indirip deneyin.")
                            )
                        }
                    }
                } catch (_: SecurityException) {
                    emitUpdateEvent(
                        JSONObject()
                            .put("state", "error")
                            .put("message", "Güvenlik doğrulaması başarısız olduğu için güncelleme iptal edildi.")
                    )
                } catch (_: Exception) {
                    emitUpdateEvent(
                        JSONObject()
                            .put("state", "error")
                            .put("message", "APK indirilemedi. İnternet bağlantınızı kontrol edip tekrar deneyin.")
                    )
                } finally {
                    conn?.disconnect()
                    isUpdating = false
                }
            }
        }

        @JavascriptInterface
        fun openReleasesPage() {
            runOnUiThread {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(RELEASES_URL)))
                } catch (_: Exception) {
                    // Sessiz geç
                }
            }
        }

        @JavascriptInterface
        fun hasBluetoothPermission(): Boolean = hasBluetoothConnectPermission()

        @JavascriptInterface
        fun requestBluetoothPermission() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                runOnUiThread {
                    bluetoothPermissionLauncher.launch(
                        arrayOf(
                            Manifest.permission.BLUETOOTH_CONNECT,
                            Manifest.permission.BLUETOOTH_SCAN
                        )
                    )
                }
            }
        }

        @JavascriptInterface
        fun isBluetoothEnabled(): Boolean {
            return try {
                val manager = getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
                manager?.adapter?.isEnabled == true
            } catch (_: SecurityException) {
                false
            } catch (_: Exception) {
                false
            }
        }

        @SuppressLint("MissingPermission")
        @JavascriptInterface
        fun getPairedDevicesJson(): String {
            if (!hasBluetoothConnectPermission()) {
                return JSONObject().put("error", "PERMISSION_REQUIRED").toString()
            }
            return try {
                val manager = getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
                val adapter = manager?.adapter
                    ?: return JSONObject().put("error", "NO_ADAPTER").toString()
                if (!adapter.isEnabled) {
                    return JSONObject().put("error", "BLUETOOTH_OFF").toString()
                }
                val list = JSONArray()
                val bonded = adapter.bondedDevices.orEmpty()
                for (device in bonded) {
                    val name = try {
                        device.name ?: "İsimsiz Cihaz"
                    } catch (_: SecurityException) {
                        "İsimsiz Cihaz"
                    }
                    list.put(
                        JSONObject()
                            .put("name", name)
                            .put("address", device.address ?: "")
                            .put("type", device.type)
                    )
                }
                JSONObject().put("devices", list).toString()
            } catch (_: SecurityException) {
                JSONObject().put("error", "PERMISSION_REQUIRED").toString()
            } catch (_: Exception) {
                JSONObject().put("error", "UNKNOWN").toString()
            }
        }

        @JavascriptInterface
        fun openBluetoothSettings() {
            runOnUiThread {
                try {
                    startActivity(Intent(Settings.ACTION_BLUETOOTH_SETTINGS))
                } catch (_: Exception) {
                    // Cihaz desteklemiyorsa sessiz geç
                }
            }
        }

        @JavascriptInterface
        fun openAndroidAutoSettings() {
            runOnUiThread {
                try {
                    val intent = packageManager.getLaunchIntentForPackage(
                        "com.google.android.projection.gearhead"
                    )
                    if (intent != null) {
                        startActivity(intent)
                    } else {
                        startActivity(Intent(Settings.ACTION_APPLICATION_SETTINGS))
                    }
                } catch (_: Exception) {
                    try {
                        startActivity(Intent(Settings.ACTION_SETTINGS))
                    } catch (_: Exception) {
                        // Sessiz geç
                    }
                }
            }
        }

        // --- İnternetsiz P2P Konvoy Telsizi (Google Nearby Connections) ---

        @JavascriptInterface
        fun hasTelsizPermissions(): Boolean = telsizManager?.hasRequiredPermissions() == true

        @JavascriptInterface
        fun requestTelsizPermissions() {
            val missing = telsizManager?.getMissingPermissions().orEmpty()
            if (missing.isEmpty()) {
                telsizManager?.let { emitTelsizEvent(it.getStateJson()) }
                return
            }
            runOnUiThread {
                telsizPermissionLauncher.launch(missing.toTypedArray())
            }
        }

        @JavascriptInterface
        fun startTelsiz(channel: String, nickname: String) {
            runOnUiThread {
                telsizManager?.start(channel, nickname)
            }
        }

        @JavascriptInterface
        fun stopTelsiz() {
            runOnUiThread {
                telsizManager?.stop()
            }
        }

        @JavascriptInterface
        fun startTelsizTalking() {
            telsizManager?.startTalking()
        }

        @JavascriptInterface
        fun stopTelsizTalking() {
            telsizManager?.stopTalking()
        }

        @JavascriptInterface
        fun getTelsizStateJson(): String =
            telsizManager?.getStateJson()?.toString() ?: "{}"

        @JavascriptInterface
        fun startTelsizSelfTest() {
            telsizManager?.startSelfTest()
        }

        @JavascriptInterface
        fun stopTelsizSelfTest() {
            telsizManager?.stopSelfTest()
        }

        @JavascriptInterface
        fun getSystemStateJson(): String = getSystemStateJsonObj().toString()

        @JavascriptInterface
        fun isCarDisplay(): Boolean = isRunningOnCarDisplay()
    }

    private fun guessMimeType(path: String): String {
        val ext = path.substringAfterLast('.', "").lowercase()
        return when (ext) {
            "html" -> "text/html"
            "js", "mjs" -> "application/javascript"
            "css" -> "text/css"
            "json", "webmanifest" -> "application/json"
            "svg" -> "image/svg+xml"
            "png" -> "image/png"
            "jpg", "jpeg" -> "image/jpeg"
            "woff" -> "font/woff"
            "woff2" -> "font/woff2"
            else -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
        }
    }

    companion object {
        private const val ASSET_HOST = "appassets.androidplatform.net"
        private const val OFFLINE_URL = "https://$ASSET_HOST/index.html"
        private const val LIVE_HOST = "brn33.github.io"
        private const val LIVE_URL = "https://$LIVE_HOST/MokkaKokpit/"
        private const val RELEASES_URL = "https://github.com/BRN33/MokkaKokpit/releases/latest"
        private const val LATEST_RELEASE_API = "https://api.github.com/repos/BRN33/MokkaKokpit/releases/latest"
        private const val MAX_APK_BYTES = 120L * 1024L * 1024L
        private val ALLOWED_EXTERNAL_SCHEMES = setOf("tel", "geo", "mailto", "https", "http")
        private val ALLOWED_UPDATE_HOSTS = setOf(
            "api.github.com",
            "github.com",
            "objects.githubusercontent.com",
            "release-assets.githubusercontent.com"
        )
    }
}
