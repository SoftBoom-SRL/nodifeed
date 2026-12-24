import ExpoModulesCore
import ExpoNotifications
import UIKit
import UserNotifications

/**
 Quando si tocca Sì, No o Annulla in una notifica, iOS avvia l'app in background ed
 expo-notifications dice subito al sistema di aver finito. L'app potrebbe fermarsi prima che la
 risposta arrivi al server. Qui chiediamo a iOS qualche secondo in più.
 */
public class AnswerTimeSubscriber: ExpoAppDelegateSubscriber, NotificationDelegate {
  private static let seconds = 20.0

  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    NotificationCenterManager.shared.addDelegate(self)
    return true
  }

  nonisolated public func didReceive(_ response: UNNotificationResponse, completionHandler: @escaping () -> Void) -> Bool {
    if response.actionIdentifier != UNNotificationDefaultActionIdentifier {
      DispatchQueue.main.async { Self.keepAwake() }
    }
    // false: la risposta la gestisce sempre expo-notifications
    return false
  }

  @MainActor private static func keepAwake() {
    var task = UIBackgroundTaskIdentifier.invalid
    let end = {
      guard task != .invalid else { return }
      UIApplication.shared.endBackgroundTask(task)
      task = .invalid
    }
    task = UIApplication.shared.beginBackgroundTask(withName: "risposta", expirationHandler: end)
    DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: end)
  }
}
