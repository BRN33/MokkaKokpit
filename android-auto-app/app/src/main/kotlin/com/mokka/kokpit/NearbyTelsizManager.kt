package com.mokka.kokpit

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import com.google.android.gms.nearby.Nearby
import com.google.android.gms.nearby.connection.AdvertisingOptions
import com.google.android.gms.nearby.connection.ConnectionInfo
import com.google.android.gms.nearby.connection.ConnectionLifecycleCallback
import com.google.android.gms.nearby.connection.ConnectionResolution
import com.google.android.gms.nearby.connection.ConnectionsStatusCodes
import com.google.android.gms.nearby.connection.DiscoveredEndpointInfo
import com.google.android.gms.nearby.connection.DiscoveryOptions
import com.google.android.gms.nearby.connection.EndpointDiscoveryCallback
import com.google.android.gms.nearby.connection.Payload
import com.google.android.gms.nearby.connection.PayloadCallback
import com.google.android.gms.nearby.connection.PayloadTransferUpdate
import com.google.android.gms.nearby.connection.Strategy
import org.json.JSONArray
import org.json.JSONObject
import java.nio.ByteBuffer
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.abs
import kotlin.math.sqrt

/**
 * İnternetsiz P2P Konvoy Telsizi (Google Nearby Connections API - Strategy.P2P_CLUSTER).
 * - Gerçek zamanlı paket başlığı (type + talkId + seq) ile eski/kuyrukta bekleyen sesleri atar.
 * - Gönderici tarafında in-flight sınırı, alıcı tarafında sınırlı jitter buffer ve anlık flush uygular.
 * - 16 kHz Mono 16-bit PCM (100 ms paketler) ile düşük gecikmeli Bas-Konuş / Dokun-Konuş sağlar.
 */
class NearbyTelsizManager(
    private val context: Context,
    private val onEvent: (JSONObject) -> Unit
) {
    private data class VoiceFrame(
        val talkId: Int,
        val seq: Int,
        val receivedAtMs: Long,
        val pcm: ByteArray
    )

    private val connectionsClient = Nearby.getConnectionsClient(context)
    private val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
    private val mainHandler = Handler(Looper.getMainLooper())

    private val isRunning = AtomicBoolean(false)
    private val isTalking = AtomicBoolean(false)
    private val isReleased = AtomicBoolean(false)
    private val selfTestCancel = AtomicBoolean(false)
    private val inFlightPayloads = AtomicInteger(0)
    private val activeSendPayloadIds = ConcurrentHashMap<Long, Long>()

    @Volatile
    private var selfTestState = "idle"
    private var selfTestThread: Thread? = null

    @Volatile
    private var activeChannel = "genel"
    @Volatile
    private var localNickname = "Mokka"
    @Volatile
    private var activeServiceId = "$SERVICE_PREFIX.genel"

    private val connectedPeers = ConcurrentHashMap<String, String>()
    private val pendingPeers = ConcurrentHashMap<String, String>()
    private val connectingIds = CopyOnWriteArraySet<String>()

    // Gerçek zamanlı alıcı kuyruğu (en fazla 6 paket ≈ 600 ms)
    private val voiceQueue = LinkedBlockingQueue<VoiceFrame>(MAX_JITTER_FRAMES)
    private val playbackLock = Any()
    private var playbackThread: Thread? = null
    @Volatile
    private var currentIncomingTalkId = 0
    @Volatile
    private var lastQueuedSeq = -1
    @Volatile
    private var lastIncomingEmitMs = 0L

    private var audioRecord: AudioRecord? = null
    private var recordThread: Thread? = null
    private var audioTrack: AudioTrack? = null
    private var audioFocusRequest: AudioFocusRequest? = null
    private var hasAudioFocus = false
    @Volatile
    private var lastIncomingActive = false
    @Volatile
    private var lastSpeakerName = ""
    @Volatile
    private var lastIncomingLevel = 0

    private val stopIncomingRunnable = Runnable {
        if (lastIncomingActive) {
            lastIncomingActive = false
            lastSpeakerName = ""
            lastIncomingLevel = 0
            abandonPlaybackAudioFocus()
            emitState(null)
        }
    }

    private val payloadCallback = object : PayloadCallback() {
        override fun onPayloadReceived(endpointId: String, payload: Payload) {
            if (!isRunning.get() || isReleased.get()) return
            if (payload.type != Payload.Type.BYTES) return
            val bytes = payload.asBytes() ?: return
            if (bytes.isEmpty()) return

            val packetType = bytes[0]
            when (packetType) {
                TYPE_START -> {
                    val talkId = if (bytes.size >= 5) readInt(bytes, 1) else 0
                    resetIncomingStream(talkId)
                    return
                }
                TYPE_END -> {
                    val endTalkId = if (bytes.size >= 5) readInt(bytes, 1) else currentIncomingTalkId
                    if (endTalkId == currentIncomingTalkId || endTalkId == 0) {
                        // Kısa kuyruğun doğal bitişi için kısa zaman aşımı kur
                        mainHandler.removeCallbacks(stopIncomingRunnable)
                        mainHandler.postDelayed(stopIncomingRunnable, END_GRACE_MS)
                    }
                    return
                }
                TYPE_VOICE -> {
                    val hasHeader = bytes.size > HEADER_BYTES
                    if (!hasHeader && bytes.size <= 3) return

                    val talkId: Int
                    val seq: Int
                    val pcmOffset: Int
                    if (hasHeader) {
                        talkId = readInt(bytes, 1)
                        seq = readInt(bytes, 5)
                        pcmOffset = HEADER_BYTES
                    } else {
                        // Eski istemci sürümü uyumu (1 byte type + PCM)
                        talkId = 0
                        seq = -1
                        pcmOffset = 1
                    }

                    val pcmLength = bytes.size - pcmOffset
                    if (pcmLength <= 1) return

                    // Yeni bir konuşma başladıysa önceki ses tamponunu anında temizle
                    if (talkId != 0 && talkId != currentIncomingTalkId) {
                        resetIncomingStream(talkId)
                    } else if (seq >= 0 && seq <= lastQueuedSeq) {
                        // Sırası geçmiş / gecikmeli eski paketi at
                        return
                    }
                    if (seq >= 0) lastQueuedSeq = seq

                    val pcm = ByteArray(pcmLength)
                    System.arraycopy(bytes, pcmOffset, pcm, 0, pcmLength)
                    val frame = VoiceFrame(talkId, seq, System.currentTimeMillis(), pcm)

                    // Kuyruk doluysa en eski paketi düşür ki eski ses asla birikmesin
                    while (!voiceQueue.offer(frame)) {
                        voiceQueue.poll()
                    }

                    val speaker = connectedPeers[endpointId] ?: "Yakındaki Araç"
                    val level = computeRmsPercent(pcm, 0, pcmLength)
                    mainHandler.removeCallbacks(stopIncomingRunnable)
                    mainHandler.postDelayed(stopIncomingRunnable, INCOMING_TIMEOUT_MS)

                    val now = System.currentTimeMillis()
                    if (!lastIncomingActive || lastSpeakerName != speaker || now - lastIncomingEmitMs > 120L) {
                        lastIncomingActive = true
                        lastSpeakerName = speaker
                        lastIncomingLevel = level
                        lastIncomingEmitMs = now
                        emitState(null)
                    }
                }
            }
        }

        override fun onPayloadTransferUpdate(endpointId: String, update: PayloadTransferUpdate) {
            val status = update.status
            if (status == PayloadTransferUpdate.Status.SUCCESS ||
                status == PayloadTransferUpdate.Status.FAILURE ||
                status == PayloadTransferUpdate.Status.CANCELED
            ) {
                if (activeSendPayloadIds.remove(update.payloadId) != null) {
                    val v = inFlightPayloads.decrementAndGet()
                    if (v < 0) inFlightPayloads.set(0)
                }
            }
        }
    }

    private val connectionLifecycleCallback = object : ConnectionLifecycleCallback() {
        override fun onConnectionInitiated(endpointId: String, info: ConnectionInfo) {
            if (!isRunning.get() || connectedPeers.size >= MAX_PEERS) {
                connectionsClient.rejectConnection(endpointId)
                return
            }
            pendingPeers[endpointId] = sanitizeNickname(info.endpointName)
            connectionsClient.acceptConnection(endpointId, payloadCallback)
        }

        override fun onConnectionResult(endpointId: String, result: ConnectionResolution) {
            connectingIds.remove(endpointId)
            val peerName = pendingPeers.remove(endpointId) ?: "Mokka-Cihaz"
            when (result.status.statusCode) {
                ConnectionsStatusCodes.STATUS_OK -> {
                    connectedPeers[endpointId] = peerName
                    emitState("$peerName bağlandı.")
                }
                ConnectionsStatusCodes.STATUS_CONNECTION_REJECTED -> {
                    emitState("$peerName bağlantıyı reddetti.")
                }
                else -> {
                    emitState(null)
                }
            }
        }

        override fun onDisconnected(endpointId: String) {
            connectingIds.remove(endpointId)
            pendingPeers.remove(endpointId)
            val removed = connectedPeers.remove(endpointId)
            if (connectedPeers.isEmpty()) {
                resetIncomingStream(0)
                mainHandler.removeCallbacks(stopIncomingRunnable)
                mainHandler.post(stopIncomingRunnable)
            }
            if (removed != null) {
                emitState("$removed ayrıldı.")
            } else {
                emitState(null)
            }
        }
    }

    private val endpointDiscoveryCallback = object : EndpointDiscoveryCallback() {
        override fun onEndpointFound(endpointId: String, info: DiscoveredEndpointInfo) {
            if (!isRunning.get()) return
            if (info.serviceId != activeServiceId) return
            if (connectedPeers.containsKey(endpointId) || connectingIds.containsKey(endpointId)) return
            if (connectedPeers.size >= MAX_PEERS) return

            connectingIds.add(endpointId)
            connectionsClient.requestConnection(
                localNickname,
                endpointId,
                connectionLifecycleCallback
            ).addOnFailureListener {
                connectingIds.remove(endpointId)
            }
        }

        override fun onEndpointLost(endpointId: String) {
            connectingIds.remove(endpointId)
        }
    }

    private fun startPlaybackLoop() {
        if (playbackThread?.isAlive == true) return
        playbackThread = Thread({
            while (isRunning.get() && !isReleased.get()) {
                val frame = try {
                    voiceQueue.poll(150L, TimeUnit.MILLISECONDS)
                } catch (_: InterruptedException) {
                    break
                } ?: continue

                // Bayat paketi (> 650 ms) kesinlikle oynatma — eski ses yankısını önler
                val ageMs = System.currentTimeMillis() - frame.receivedAtMs
                if (ageMs > MAX_PACKET_AGE_MS) continue
                if (frame.talkId != 0 && currentIncomingTalkId != 0 && frame.talkId != currentIncomingTalkId) {
                    continue
                }

                requestPlaybackAudioFocus()
                writePcmToTrack(frame.pcm, 0, frame.pcm.size)
            }
        }, "mokka-telsiz-play").apply {
            isDaemon = true
            priority = Thread.MAX_PRIORITY - 1
            start()
        }
    }

    private fun resetIncomingStream(newTalkId: Int) {
        currentIncomingTalkId = newTalkId
        lastQueuedSeq = -1
        voiceQueue.clear()
        flushAudioTrack()
    }

    fun start(rawChannel: String, rawNickname: String) {
        if (isReleased.get()) return
        if (!hasRequiredPermissions()) {
            emitError("Telsiz için mikrofon ve yakın cihaz izinlerini onaylayın.")
            return
        }

        stopInternal(emitAfter = false)

        activeChannel = sanitizeChannel(rawChannel)
        localNickname = sanitizeNickname(rawNickname)
        activeServiceId = "$SERVICE_PREFIX.$activeChannel"
        isRunning.set(true)
        inFlightPayloads.set(0)
        activeSendPayloadIds.clear()
        startPlaybackLoop()

        val advertisingOptions = AdvertisingOptions.Builder()
            .setStrategy(Strategy.P2P_CLUSTER)
            .build()
        val discoveryOptions = DiscoveryOptions.Builder()
            .setStrategy(Strategy.P2P_CLUSTER)
            .build()

        connectionsClient.startAdvertising(
            localNickname,
            activeServiceId,
            connectionLifecycleCallback,
            advertisingOptions
        ).addOnFailureListener { e ->
            if (isRunning.get()) {
                emitError("Yayın başlatılamadı (Bluetooth ve Wi-Fi açık olmalı): ${e.message ?: "Bilinmeyen hata"}")
            }
        }

        connectionsClient.startDiscovery(
            activeServiceId,
            endpointDiscoveryCallback,
            discoveryOptions
        ).addOnFailureListener { e ->
            if (isRunning.get()) {
                emitError("Cihaz arama başlatılamadı (Bluetooth ve Konum açık olmalı): ${e.message ?: "Bilinmeyen hata"}")
            }
        }

        emitState("Kanal '$activeChannel' dinleniyor. Aynı kanaldaki cihazlar aranıyor...")
    }

    fun stop() {
        stopInternal(emitAfter = true)
    }

    private fun stopInternal(emitAfter: Boolean) {
        stopTalkingInternal(sendEndPacket = false)
        isRunning.set(false)
        playbackThread?.interrupt()
        playbackThread = null
        resetIncomingStream(0)
        inFlightPayloads.set(0)
        activeSendPayloadIds.clear()
        try {
            connectionsClient.stopAdvertising()
        } catch (_: Exception) {
        }
        try {
            connectionsClient.stopDiscovery()
        } catch (_: Exception) {
        }
        try {
            connectionsClient.stopAllEndpoints()
        } catch (_: Exception) {
        }
        connectedPeers.clear()
        pendingPeers.clear()
        connectingIds.clear()
        mainHandler.removeCallbacks(stopIncomingRunnable)
        lastIncomingActive = false
        lastSpeakerName = ""
        lastIncomingLevel = 0
        abandonPlaybackAudioFocus()
        releaseAudioTrack()

        if (emitAfter && !isReleased.get()) {
            emitState("Telsiz kapatıldı.")
        }
    }

    @Volatile
    private var currentSendTalkId = 0

    @SuppressLint("MissingPermission")
    fun startTalking() {
        if (!isRunning.get()) {
            emitError("Önce telsiz ağını başlatın.")
            return
        }
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED
        ) {
            emitError("Mikrofon izni verilmemiş.")
            return
        }
        if (isTalking.getAndSet(true)) return

        // Kendi konuşmamıza geçerken bekleyen eski gelen sesleri temizle
        resetIncomingStream(0)

        val minBuf = AudioRecord.getMinBufferSize(
            SAMPLE_RATE,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        )
        val bufferSize = maxOf(minBuf * 2, CHUNK_BYTES * 2, 6400)

        val recorder = try {
            AudioRecord(
                MediaRecorder.AudioSource.MIC,
                SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                bufferSize
            )
        } catch (_: Exception) {
            isTalking.set(false)
            emitError("Mikrofon açılamadı.")
            return
        }

        if (recorder.state != AudioRecord.STATE_INITIALIZED) {
            recorder.release()
            isTalking.set(false)
            emitError("Mikrofon başlatılamadı.")
            return
        }

        val talkId = ((System.currentTimeMillis() and 0x7FFFFFFFL).toInt()).let { if (it == 0) 1 else it }
        currentSendTalkId = talkId

        // Karşı tarafların eski kuyruk tamponunu anında temizlemesi için START paketi gönder
        val initialPeers = connectedPeers.keys.toList()
        if (initialPeers.isNotEmpty()) {
            sendControlPacket(initialPeers, TYPE_START, talkId)
        }

        audioRecord = recorder
        try {
            recorder.startRecording()
        } catch (_: Exception) {
            recorder.release()
            audioRecord = null
            isTalking.set(false)
            emitError("Kayıt başlatılamadı.")
            return
        }

        emitState(
            if (connectedPeers.isEmpty()) "Konuşuluyor (henüz bağlı cihaz yok)..."
            else "Ses ${connectedPeers.size} cihaza canlı iletiliyor...",
            micLevel = 0
        )

        recordThread = Thread({
            val pcmBuf = ByteArray(CHUNK_BYTES)
            var seq = 0
            var lastMeterEmit = 0L
            while (isTalking.get() && isRunning.get() && !isReleased.get()) {
                val read = try {
                    recorder.read(pcmBuf, 0, pcmBuf.size)
                } catch (_: Exception) {
                    break
                }
                if (read > 0) {
                    val now = System.currentTimeMillis()
                    // Çok uzun süre takılı kalan eski in-flight kayıtlarını temizle (1.5 sn+)
                    if (activeSendPayloadIds.isNotEmpty()) {
                        val iter = activeSendPayloadIds.entries.iterator()
                        while (iter.hasNext()) {
                            val e = iter.next()
                            if (now - e.value > STALE_INFLIGHT_MS) {
                                iter.remove()
                                val v = inFlightPayloads.decrementAndGet()
                                if (v < 0) inFlightPayloads.set(0)
                            }
                        }
                    }

                    val peers = connectedPeers.keys.toList()
                    // Bluetooth yavaşladığında kuyruk şişmesini önlemek için in-flight sınırı uygula
                    if (peers.isNotEmpty() && inFlightPayloads.get() < MAX_INFLIGHT_PAYLOADS) {
                        val packet = ByteArray(HEADER_BYTES + read)
                        packet[0] = TYPE_VOICE
                        writeInt(packet, 1, talkId)
                        writeInt(packet, 5, seq++)
                        System.arraycopy(pcmBuf, 0, packet, HEADER_BYTES, read)
                        val payload = Payload.fromBytes(packet)
                        activeSendPayloadIds[payload.id] = now
                        inFlightPayloads.incrementAndGet()
                        try {
                            connectionsClient.sendPayload(peers, payload)
                                .addOnFailureListener {
                                    if (activeSendPayloadIds.remove(payload.id) != null) {
                                        val v = inFlightPayloads.decrementAndGet()
                                        if (v < 0) inFlightPayloads.set(0)
                                    }
                                }
                        } catch (_: Exception) {
                            if (activeSendPayloadIds.remove(payload.id) != null) {
                                val v = inFlightPayloads.decrementAndGet()
                                if (v < 0) inFlightPayloads.set(0)
                            }
                        }
                    }

                    if (now - lastMeterEmit >= 110L) {
                        lastMeterEmit = now
                        val level = computeRmsPercent(pcmBuf, 0, read)
                        emitState(null, micLevel = level)
                    }
                }
            }
        }, "mokka-telsiz-mic").apply {
            isDaemon = true
            start()
        }
    }

    fun stopTalking() {
        stopTalkingInternal(sendEndPacket = true)
    }

    private fun stopTalkingInternal(sendEndPacket: Boolean) {
        val wasTalking = isTalking.getAndSet(false)
        val finishedTalkId = currentSendTalkId
        try {
            recordThread?.join(250L)
        } catch (_: InterruptedException) {
        }
        recordThread = null

        audioRecord?.let { rec ->
            try {
                if (rec.recordingState == AudioRecord.RECORDSTATE_RECORDING) {
                    rec.stop()
                }
            } catch (_: Exception) {
            }
            try {
                rec.release()
            } catch (_: Exception) {
            }
        }
        audioRecord = null

        if (sendEndPacket && wasTalking && isRunning.get()) {
            val peers = connectedPeers.keys.toList()
            if (peers.isNotEmpty()) {
                sendControlPacket(peers, TYPE_END, finishedTalkId)
            }
            emitState(null, micLevel = 0)
        }
    }

    private fun sendControlPacket(peers: List<String>, type: Byte, talkId: Int) {
        val buf = ByteArray(5)
        buf[0] = type
        writeInt(buf, 1, talkId)
        try {
            connectionsClient.sendPayload(peers, Payload.fromBytes(buf))
        } catch (_: Exception) {
        }
    }

    private fun writePcmToTrack(data: ByteArray, offset: Int, length: Int) {
        synchronized(playbackLock) {
            val track = ensureAudioTrack() ?: return
            try {
                if (track.playState != AudioTrack.PLAYSTATE_PLAYING) {
                    track.play()
                }
                track.write(data, offset, length, AudioTrack.WRITE_BLOCKING)
            } catch (_: Exception) {
                releaseAudioTrackLocked()
            }
        }
    }

    private fun flushAudioTrack() {
        synchronized(playbackLock) {
            audioTrack?.let { track ->
                try {
                    if (track.playState == AudioTrack.PLAYSTATE_PLAYING) {
                        track.pause()
                        track.flush()
                    }
                } catch (_: Exception) {
                }
            }
        }
    }

    private fun ensureAudioTrack(): AudioTrack? {
        audioTrack?.let {
            if (it.state == AudioTrack.STATE_INITIALIZED) return it
        }
        return try {
            val minBuf = AudioTrack.getMinBufferSize(
                SAMPLE_RATE,
                AudioFormat.CHANNEL_OUT_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            )
            val attrs = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build()
            val format = AudioFormat.Builder()
                .setSampleRate(SAMPLE_RATE)
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                .build()
            val track = AudioTrack.Builder()
                .setAudioAttributes(attrs)
                .setAudioFormat(format)
                .setBufferSizeInBytes(maxOf(minBuf, 6400))
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build()
            if (track.state == AudioTrack.STATE_INITIALIZED) {
                audioTrack = track
                track
            } else {
                track.release()
                null
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun releaseAudioTrack() {
        synchronized(playbackLock) {
            releaseAudioTrackLocked()
        }
    }

    private fun releaseAudioTrackLocked() {
        audioTrack?.let { track ->
            try {
                if (track.playState == AudioTrack.PLAYSTATE_PLAYING) {
                    track.pause()
                    track.flush()
                    track.stop()
                }
            } catch (_: Exception) {
            }
            try {
                track.release()
            } catch (_: Exception) {
            }
        }
        audioTrack = null
    }

    @Suppress("DEPRECATION")
    private fun requestPlaybackAudioFocus() {
        if (hasAudioFocus) return
        val am = audioManager ?: return
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val attrs = AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
                val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                    .setAudioAttributes(attrs)
                    .setAcceptsDelayedFocusGain(false)
                    .build()
                audioFocusRequest = req
                hasAudioFocus = am.requestAudioFocus(req) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
            } else {
                hasAudioFocus = am.requestAudioFocus(
                    null,
                    AudioManager.STREAM_MUSIC,
                    AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK
                ) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
            }
        } catch (_: Exception) {
        }
    }

    @Suppress("DEPRECATION")
    private fun abandonPlaybackAudioFocus() {
        if (!hasAudioFocus) return
        val am = audioManager ?: return
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                audioFocusRequest?.let { am.abandonAudioFocusRequest(it) }
            } else {
                am.abandonAudioFocus(null)
            }
        } catch (_: Exception) {
        } finally {
            hasAudioFocus = false
            audioFocusRequest = null
        }
    }

    private fun computeRmsPercent(buf: ByteArray, offset: Int, length: Int): Int {
        val sampleCount = length / 2
        if (sampleCount <= 0) return 0
        var sumSq = 0.0
        var i = offset
        val end = offset + sampleCount * 2
        while (i + 1 < end) {
            val lo = buf[i].toInt() and 0xFF
            val hi = buf[i + 1].toInt()
            val sample = ((hi shl 8) or lo).toShort().toDouble()
            sumSq += sample * sample
            i += 2
        }
        val rms = sqrt(sumSq / sampleCount)
        return ((abs(rms) / 8000.0) * 100.0).toInt().coerceIn(0, 100)
    }

    fun hasRequiredPermissions(): Boolean {
        return getMissingPermissions().isEmpty()
    }

    fun getMissingPermissions(): List<String> {
        val needed = mutableListOf(
            Manifest.permission.RECORD_AUDIO,
            Manifest.permission.ACCESS_FINE_LOCATION
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            needed.add(Manifest.permission.BLUETOOTH_SCAN)
            needed.add(Manifest.permission.BLUETOOTH_ADVERTISE)
            needed.add(Manifest.permission.BLUETOOTH_CONNECT)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            needed.add(Manifest.permission.NEARBY_WIFI_DEVICES)
        }
        return needed.filter {
            ContextCompat.checkSelfPermission(context, it) != PackageManager.PERMISSION_GRANTED
        }
    }

    @SuppressLint("MissingPermission")
    fun startSelfTest() {
        if (isReleased.get()) return
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED
        ) {
            emitError("Yankı testi için mikrofon iznini onaylayın.")
            return
        }
        if (isTalking.get()) {
            stopTalkingInternal(sendEndPacket = true)
        }
        stopSelfTest()

        selfTestCancel.set(false)
        selfTestState = "recording"
        emitState("Yankı testi: 3 saniye konuşun...", micLevel = 0)

        selfTestThread = Thread({
            val minBuf = AudioRecord.getMinBufferSize(
                SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            )
            val bufferSize = maxOf(minBuf * 2, CHUNK_BYTES * 2, 6400)
            val recordedChunks = ArrayList<ByteArray>()
            var totalBytes = 0
            var peakLevel = 0
            val maxBytes = SAMPLE_RATE * 2 * 3

            var rec: AudioRecord? = null
            try {
                rec = AudioRecord(
                    MediaRecorder.AudioSource.MIC,
                    SAMPLE_RATE,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    bufferSize
                )
                if (rec.state != AudioRecord.STATE_INITIALIZED) {
                    selfTestState = "idle"
                    emitError("Mikrofon başlatılamadı.")
                    return@Thread
                }
                rec.startRecording()
                val buf = ByteArray(1600)
                var lastEmit = 0L
                while (totalBytes < maxBytes && !selfTestCancel.get() && !isReleased.get()) {
                    val read = rec.read(buf, 0, buf.size)
                    if (read > 0) {
                        val copy = buf.copyOf(read)
                        recordedChunks.add(copy)
                        totalBytes += read
                        val lvl = computeRmsPercent(copy, 0, copy.size)
                        if (lvl > peakLevel) peakLevel = lvl
                        val now = System.currentTimeMillis()
                        if (now - lastEmit >= 110L) {
                            lastEmit = now
                            emitState(null, micLevel = lvl)
                        }
                    }
                }
            } catch (_: Exception) {
                if (!selfTestCancel.get()) {
                    selfTestState = "idle"
                    emitError("Yankı testi kaydı başarısız oldu.")
                }
                return@Thread
            } finally {
                try {
                    rec?.let {
                        if (it.recordingState == AudioRecord.RECORDSTATE_RECORDING) it.stop()
                        it.release()
                    }
                } catch (_: Exception) {
                }
            }

            if (selfTestCancel.get() || isReleased.get() || recordedChunks.isEmpty()) {
                selfTestState = "idle"
                emitState(null, micLevel = 0)
                return@Thread
            }

            val mediaVol = try {
                audioManager?.getStreamVolume(AudioManager.STREAM_MUSIC) ?: -1
            } catch (_: Exception) {
                -1
            }
            val outputLabel = detectAudioOutputLabel()

            selfTestState = "playing"
            emitState("Kaydedilen ses oynatılıyor ($outputLabel · tepe %$peakLevel)...", micLevel = 0)
            var testTrack: AudioTrack? = null
            try {
                requestPlaybackAudioFocus()
                val minOut = AudioTrack.getMinBufferSize(
                    SAMPLE_RATE,
                    AudioFormat.CHANNEL_OUT_MONO,
                    AudioFormat.ENCODING_PCM_16BIT
                )
                val attrs = AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
                val format = AudioFormat.Builder()
                    .setSampleRate(SAMPLE_RATE)
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build()
                testTrack = AudioTrack.Builder()
                    .setAudioAttributes(attrs)
                    .setAudioFormat(format)
                    .setBufferSizeInBytes(maxOf(minOut * 2, 8192))
                    .setTransferMode(AudioTrack.MODE_STREAM)
                    .build()
                if (testTrack.state == AudioTrack.STATE_INITIALIZED) {
                    testTrack.play()
                    var lastEmit = 0L
                    for (chunk in recordedChunks) {
                        if (selfTestCancel.get() || isReleased.get()) break
                        testTrack.write(chunk, 0, chunk.size, AudioTrack.WRITE_BLOCKING)
                        val now = System.currentTimeMillis()
                        if (now - lastEmit >= 120L) {
                            lastEmit = now
                            emitState(null, micLevel = computeRmsPercent(chunk, 0, chunk.size))
                        }
                    }
                    if (!selfTestCancel.get() && !isReleased.get()) {
                        Thread.sleep(320L)
                    }
                }
            } catch (_: Exception) {
                if (!selfTestCancel.get()) {
                    selfTestState = "idle"
                    emitError("Yankı testi oynatması başarısız oldu.")
                }
                return@Thread
            } finally {
                try {
                    testTrack?.let {
                        if (it.playState == AudioTrack.PLAYSTATE_PLAYING) it.stop()
                        it.release()
                    }
                } catch (_: Exception) {
                }
                if (!lastIncomingActive) abandonPlaybackAudioFocus()
            }

            if (!selfTestCancel.get() && !isReleased.get()) {
                selfTestState = "done"
                val finalMsg = when {
                    mediaVol == 0 ->
                        "Medya sesi kapalı (0). Telefon veya araç multimedya sesini açıp tekrar deneyin. (Kayıt tepe: %$peakLevel)"
                    peakLevel < 2 ->
                        "Mikrofondan ses algılanamadı (tepe %$peakLevel). Mikrofona yakın konuşup tekrar deneyin."
                    else ->
                        "Test tamamlandı ($outputLabel · kayıt tepe %$peakLevel). Sesinizi duyduysanız ses hattı hazır."
                }
                emitState(finalMsg, micLevel = 0)
            } else {
                selfTestState = "idle"
                emitState(null, micLevel = 0)
            }
        }, "mokka-telsiz-selftest").apply {
            isDaemon = true
            start()
        }
    }

    private fun detectAudioOutputLabel(): String {
        val am = audioManager ?: return "Hoparlör"
        return try {
            val devices = am.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
            val hasBt = devices.any {
                it.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
                    it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
                    it.type == AudioDeviceInfo.TYPE_BLE_HEADSET ||
                    it.type == AudioDeviceInfo.TYPE_BLE_SPEAKER
            }
            val hasWired = devices.any {
                it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
                    it.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
                    it.type == AudioDeviceInfo.TYPE_USB_DEVICE ||
                    it.type == AudioDeviceInfo.TYPE_USB_HEADSET
            }
            when {
                hasBt -> "Bluetooth / Araç"
                hasWired -> "Kablolu / USB"
                else -> "Telefon hoparlörü"
            }
        } catch (_: Exception) {
            "Hoparlör"
        }
    }

    fun stopSelfTest() {
        selfTestCancel.set(true)
        try {
            selfTestThread?.join(300L)
        } catch (_: InterruptedException) {
        }
        selfTestThread = null
        if (selfTestState == "recording" || selfTestState == "playing") {
            selfTestState = "idle"
            emitState(null, micLevel = 0)
        }
    }

    fun getStateJson(): JSONObject {
        val peersArr = JSONArray()
        for ((id, name) in connectedPeers) {
            peersArr.put(JSONObject().put("id", id).put("name", name))
        }
        return JSONObject()
            .put("active", isRunning.get())
            .put("talking", isTalking.get())
            .put("channel", activeChannel)
            .put("nickname", localNickname)
            .put("permissionsGranted", hasRequiredPermissions())
            .put("peers", peersArr)
            .put("incomingActive", lastIncomingActive)
            .put("incomingSpeaker", lastSpeakerName)
            .put("incomingLevel", lastIncomingLevel)
            .put("selfTest", selfTestState)
    }

    private fun emitState(message: String?, micLevel: Int? = null) {
        val payload = getStateJson()
        if (message != null) payload.put("message", message)
        if (micLevel != null) payload.put("micLevel", micLevel)
        onEvent(payload)
    }

    private fun emitError(message: String) {
        val payload = getStateJson().put("error", message)
        onEvent(payload)
    }

    fun release() {
        if (isReleased.getAndSet(true)) return
        stopSelfTest()
        stopInternal(emitAfter = false)
    }

    companion object {
        private const val SERVICE_PREFIX = "com.mokka.kokpit.telsiz"
        private const val SAMPLE_RATE = 16000
        private const val CHUNK_BYTES = 3200 // 100 ms @ 16kHz 16-bit mono (düşük paket yükü)
        private const val HEADER_BYTES = 9 // 1 byte type + 4 byte talkId + 4 byte seq
        private const val MAX_PEERS = 6
        private const val MAX_JITTER_FRAMES = 6 // en fazla ~600 ms gecikme tamponu
        private const val MAX_PACKET_AGE_MS = 650L
        private const val MAX_INFLIGHT_PAYLOADS = 4
        private const val STALE_INFLIGHT_MS = 1500L
        private const val INCOMING_TIMEOUT_MS = 850L
        private const val END_GRACE_MS = 300L
        private const val TYPE_VOICE: Byte = 0x01
        private const val TYPE_END: Byte = 0x02
        private const val TYPE_START: Byte = 0x03

        private fun writeInt(buf: ByteArray, offset: Int, value: Int) {
            ByteBuffer.wrap(buf, offset, 4).putInt(value)
        }

        private fun readInt(buf: ByteArray, offset: Int): Int {
            return ByteBuffer.wrap(buf, offset, 4).int
        }

        private fun sanitizeChannel(raw: String): String {
            val cleaned = raw.lowercase().filter { it in 'a'..'z' || it in '0'..'9' }.take(16)
            return if (cleaned.isNotEmpty()) cleaned else "genel"
        }

        private fun sanitizeNickname(raw: String): String {
            val cleaned = raw.trim().replace(Regex("[\\r\\n\\t]"), " ").take(20)
            return if (cleaned.isNotEmpty()) cleaned else "Mokka"
        }
    }
}
