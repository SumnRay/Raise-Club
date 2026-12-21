import ExpoModulesCore
import AVFoundation

public class RaiseAudioRouteModule: Module {
  private var active = false

  // WebRTC configures and activates the play-and-record session; don't fight it.
  private func route(_ enabled: Bool) throws -> Bool {
    let session = AVAudioSession.sharedInstance()
    guard session.category == .playAndRecord else { return false }
    try session.overrideOutputAudioPort(enabled ? .speaker : .none)
    active = enabled
    return true
  }

  private func releaseRoute() {
    guard active else { return }
    defer { active = false }
    let session = AVAudioSession.sharedInstance()
    if session.category == .playAndRecord {
      try? session.overrideOutputAudioPort(.none)
    }
  }

  public func definition() -> ModuleDefinition {
    Name("RaiseAudioRoute")
    AsyncFunction("setSpeaker") { (enabled: Bool) -> Bool in
      try self.route(enabled)
    }.runOnQueue(.main)
    AsyncFunction("release") {
      self.releaseRoute()
    }.runOnQueue(.main)
    OnDestroy {
      self.releaseRoute()
    }
  }
}
