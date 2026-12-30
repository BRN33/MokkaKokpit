package com.mokka.kokpit

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.WindowManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.MimeTypeMap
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
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import kotlin.math.abs
import kotlin.math.sqrt

class MainActivity : AppCompatActivity(), SensorEventListener {

    private lateinit var webView: WebView
    private var pendingGeoOrigin: String? = null
    private var pendingGeoCallback: GeolocationPermissions.Callback? = null
    private var fellBackToOffline = false
    private var sensorManager: SensorManager? = null
    private var accelSensor: Sensor? = null
    private var isLinearAccel = false
    @Volatile
    private var latestAccelG: Double = -1.0

    private val locationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { results ->
            val granted = results[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
                results[Manifest.permission.ACCESS_COARSE_LOCATION] == true
            pendingGeoCallback?.invoke(pendingGeoOrigin, granted, false)
            pendingGeoOrigin = null
            pendingGeoCallback = null
            if (!askedInitialBluetooth) {
                requestBluetoothPermissionsIfMissing()
            }
        }

    private var askedInitialBluetooth = false

    private val bluetoothPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
            webView.post {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new Event('mokka-bt-permission-updated'));",
                    null
                )
            }
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Sürüş sırasında ekranı açık tut ve 7 inç tam ekran uyumu
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        applyImmersiveMode()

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

        // Uygulama açılışında konum (+ Android 12+ Bluetooth) izinlerini otomatik iste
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
                loadWithOverviewMode = true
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
            }

            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView?,
                    request: WebResourceRequest?
                ): WebResourceResponse? {
                    val uri = request?.url ?: return null
                    if (uri.host == ASSET_HOST) {
                        val rawPath = uri.path.orEmpty().trimStart('/')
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

                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    val uri = request?.url ?: return false
                    if (uri.host == ASSET_HOST || uri.host == LIVE_HOST) return false

                    val scheme = uri.scheme.orEmpty()
                    if (scheme == "tel" || scheme == "geo" || scheme == "mailto" || scheme == "https" || scheme == "http") {
                        return try {
                            startActivity(Intent(Intent.ACTION_VIEW, uri))
                            true
                        } catch (_: Exception) {
                            true
                        }
                    }
                    return false
                }
            }
        }

        setContentView(webView)
        if (isNetworkAvailable()) {
            webView.loadUrl(LIVE_URL)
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
        applyImmersiveMode()
        accelSensor?.let {
            sensorManager?.registerListener(this, it, SensorManager.SENSOR_DELAY_UI)
        }
    }

    override fun onPause() {
        sensorManager?.unregisterListener(this)
        super.onPause()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) applyImmersiveMode()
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

    private fun applyImmersiveMode() {
        try {
            WindowCompat.setDecorFitsSystemWindows(window, false)
            val controller = WindowCompat.getInsetsController(window, window.decorView)
            controller.systemBarsBehavior =
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            controller.hide(WindowInsetsCompat.Type.systemBars())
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

    inner class AndroidBridge {

        @JavascriptInterface
        fun isNativeAndroid(): Boolean = true

        @JavascriptInterface
        fun getAppVersion(): String {
            return try {
                val info = packageManager.getPackageInfo(packageName, 0)
                info.versionName ?: "1.6.0"
            } catch (_: Exception) {
                "1.6.0"
            }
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
        fun openReleasesPage() {
            runOnUiThread {
                try {
                    startActivity(
                        Intent(
                            Intent.ACTION_VIEW,
                            Uri.parse(RELEASES_URL)
                        )
                    )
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
    }
}
