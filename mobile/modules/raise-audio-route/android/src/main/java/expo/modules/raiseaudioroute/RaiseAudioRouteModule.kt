package expo.modules.raiseaudioroute

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Select a communication output, never alter the user's system volume.
 * WebRTC owns microphone, focus and media tracks; this module owns only its route.
 */
class RaiseAudioRouteModule : Module() {
  private var manager: AudioManager? = null
  private var changedMode = false
  private var previousMode = AudioManager.MODE_NORMAL
  private var previousSpeaker = false
  private var active = false

  @Suppress("DEPRECATION")
  private fun route(enabled: Boolean): Boolean {
    val audio = manager ?: (appContext.reactContext?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager)
      ?: return false
    manager = audio
    if (!active) {
      previousMode = audio.mode
      previousSpeaker = audio.isSpeakerphoneOn
      active = true
    }
    if (enabled) {
      if (audio.mode == AudioManager.MODE_NORMAL) {
        audio.mode = AudioManager.MODE_IN_COMMUNICATION
        changedMode = true
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val speaker = audio.availableCommunicationDevices.firstOrNull {
          it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
        } ?: return false
        return audio.setCommunicationDevice(speaker)
      }
      audio.isSpeakerphoneOn = true
      return audio.isSpeakerphoneOn
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      audio.clearCommunicationDevice()
    } else {
      audio.isSpeakerphoneOn = false
    }
    return true
  }

  @Suppress("DEPRECATION")
  private fun releaseRoute() {
    val audio = manager ?: return
    try {
      if (active) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) audio.clearCommunicationDevice()
        else audio.isSpeakerphoneOn = previousSpeaker
        if (changedMode && audio.mode == AudioManager.MODE_IN_COMMUNICATION) audio.mode = previousMode
      }
    } finally {
      manager = null
      active = false
      changedMode = false
    }
  }

  override fun definition() = ModuleDefinition {
    Name("RaiseAudioRoute")
    AsyncFunction("setSpeaker") { enabled: Boolean ->
      route(enabled)
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("release") {
      releaseRoute()
    }.runOnQueue(Queues.MAIN)
    OnDestroy {
      try { releaseRoute() } catch (_: Exception) {}
    }
  }
}
