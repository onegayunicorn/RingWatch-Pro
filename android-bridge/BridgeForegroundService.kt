package com.ringwatch.bridge

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Build
import android.os.IBinder
import android.os.RemoteException
import com.sxr.sdk.ble.keepfit.aidl.IRemoteService
import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.call
import io.ktor.server.cio.CIO
import io.ktor.server.engine.EmbeddedServer
import io.ktor.server.engine.embeddedServer
import io.ktor.server.request.receiveText
import io.ktor.server.response.respondText
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.routing
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicReference

enum class BridgeState { DISCONNECTED, BINDING, CONNECTED, SERVICE_DIED }

data class TelemetrySnapshot(
    val packetId: String,
    val capturedAtMs: Long,
    val serviceUuid: String?,
    val charUuid: String?,
    val rawHex: String?,
    val bridgeState: BridgeState,
    val lastError: String? = null,
)

class BridgeForegroundService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var remote: IRemoteService? = null
    private var server: EmbeddedServer<*, *>? = null
    private var reconnect: Job? = null
    private var bound = false
    private val state = AtomicReference(BridgeState.DISCONNECTED)
    private val latest = AtomicReference(
        TelemetrySnapshot("init-0", 0L, null, null, null, BridgeState.DISCONNECTED),
    )

    private val connection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
            remote = IRemoteService.Stub.asInterface(binder)
            state.set(BridgeState.CONNECTED)
            reconnect?.cancel()
            authorize()
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            remote = null
            bound = false
            state.set(BridgeState.DISCONNECTED)
            updateError("AIDL service disconnected")
            scheduleRebind()
        }

        override fun onBindingDied(name: ComponentName?) {
            remote = null
            bound = false
            state.set(BridgeState.SERVICE_DIED)
            updateError("AIDL binding died")
            unbindSafely()
            scheduleRebind()
        }
    }

    override fun onCreate() {
        super.onCreate()
        startForeground(1041, notification())
        server = embeddedServer(CIO, host = "127.0.0.1", port = 8080) {
            routing {
                get("/health") {
                    val snapshot = latest.get()
                    val body = JSONObject()
                        .put("ok", snapshot.bridgeState == BridgeState.CONNECTED)
                        .put("bridge_state", snapshot.bridgeState.name)
                        .put("last_error", snapshot.lastError ?: JSONObject.NULL)
                    call.respondText(body.toString(), ContentType.Application.Json)
                }
                get("/telemetry") {
                    val snapshot = latest.get()
                    val status = if (snapshot.bridgeState == BridgeState.CONNECTED) {
                        HttpStatusCode.OK
                    } else {
                        HttpStatusCode.ServiceUnavailable
                    }
                    call.respondText(snapshot.toJson(), ContentType.Application.Json, status)
                }
                post("/telemetry") {
                    val body = call.receiveText()
                    if (body.length > 16_384) {
                        call.respondText("{}", ContentType.Application.Json, HttpStatusCode.PayloadTooLarge)
                        return@post
                    }
                    call.respondText("{\"status\":\"accepted\",\"stored\":false}", ContentType.Application.Json)
                }
                get("/stream") {
                    call.respondText("event: boundary\ndata: {\"status\":\"raw_unverified\"}\n\n", ContentType.Text.EventStream)
                }
            }
        }.start(wait = false)
        bindVendor()
    }

    private fun bindVendor() {
        state.set(BridgeState.BINDING)
        val intent = Intent("com.sxr.sdk.ble.keepfit.aidl.IRemoteService").setPackage("com.sxr.sdk.ble.keepfit")
        bound = try {
            bindService(intent, connection, Context.BIND_AUTO_CREATE)
        } catch (ex: SecurityException) {
            updateError("Bind denied: ${ex.message}")
            false
        }
        if (!bound) scheduleRebind()
    }

    private fun scheduleRebind() {
        if (reconnect?.isActive == true) return
        reconnect = scope.launch {
            var delayMs = 2_000L
            while (state.get() != BridgeState.CONNECTED) {
                delay(delayMs)
                bindVendor()
                delayMs = (delayMs * 2).coerceAtMost(30_000L)
            }
        }
    }

    private fun authorize() {
        val service = remote ?: return
        try {
            // Credentials must come from secure native storage; never expose them over HTTP.
            service.registerCallback2(0, "", "", true)
        } catch (ex: RemoteException) {
            updateError("registerCallback2 failed: ${ex.message}")
        }
    }

    fun onRawGattNotification(serviceUuid: String, charUuid: String, bytes: ByteArray) {
        val raw = bytes.joinToString("") { "%02x".format(it) }
        val now = System.currentTimeMillis()
        latest.set(
            TelemetrySnapshot(
                packetId = sha256("$serviceUuid|$charUuid|$now|$raw"),
                capturedAtMs = now,
                serviceUuid = serviceUuid,
                charUuid = charUuid,
                rawHex = raw,
                bridgeState = BridgeState.CONNECTED,
            ),
        )
    }

    private fun updateError(message: String) {
        latest.set(latest.get().copy(bridgeState = state.get(), lastError = message))
    }

    private fun TelemetrySnapshot.toJson(): String = JSONObject().apply {
        put("schema_version", "1.0.0")
        put("packet_id", packetId)
        put("captured_at_ms", capturedAtMs)
        put("mode", "live")
        put("bridge_state", bridgeState.name)
        put("last_error", lastError ?: JSONObject.NULL)
        put("source", JSONObject().put("bridge", "android-sxr-aidl-bridge").put("transport", "aidl+gatt"))
        put("gatt", JSONObject().apply {
            put("service_uuid", serviceUuid ?: JSONObject.NULL)
            put("char_uuid", charUuid ?: JSONObject.NULL)
            put("direction", "notify")
            put("raw_hex", rawHex ?: JSONObject.NULL)
        })
        put("metrics", JSONObject().apply {
            for (key in listOf("heart_rate_bpm", "spo2_pct", "ecg_mv", "eeg_index")) {
                put(key, JSONObject().put("status", "UNAVAILABLE").put("value", JSONObject.NULL))
            }
        })
        put("gates", JSONObject().apply {
            put("simulated_data_allowed", false)
            put("verified_decoder", false)
        })
    }.toString()

    private fun sha256(input: String): String = MessageDigest.getInstance("SHA-256")
        .digest(input.toByteArray())
        .joinToString("") { "%02x".format(it) }

    private fun notification(): Notification {
        val channel = "ringwatch_bridge"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getSystemService(NotificationManager::class.java).createNotificationChannel(
                NotificationChannel(channel, "RingWatch Bridge", NotificationManager.IMPORTANCE_LOW),
            )
        }
        return Notification.Builder(this, channel)
            .setContentTitle("RingWatch Bridge Active")
            .setContentText("Loopback telemetry on 127.0.0.1:8080")
            .build()
    }

    private fun unbindSafely() {
        if (bound) {
            runCatching { unbindService(connection) }
            bound = false
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        reconnect?.cancel()
        unbindSafely()
        server?.stop(1_000, 2_000)
        scope.cancel()
        super.onDestroy()
    }
}
