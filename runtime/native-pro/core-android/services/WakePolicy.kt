package org.danphe.nativepro.services

/**
 * WakePolicy.kt
 * Danphe-Native Pro
 *
 * Pure decisions for the register-driven wake agent (0x0641 / 0x0642).
 * No Android imports on purpose, so the rules are unit-testable on the JVM.
 *
 * STRICTLY ZERO JSON, ZERO REGEX.
 */
object WakePolicy {

    const val ACTION_RELEASE = 0
    const val ACTION_WAKE = 1
    const val ACTION_WAKE_UNLOCK = 2

    const val SOURCE_SISO = 0
    const val SOURCE_SMS = 1
    const val SOURCE_CALL = 2
    const val SOURCE_NOTIF = 3
    const val SOURCE_FCM = 4

    fun isValidCommand(ctrl: Int): Boolean =
        ctrl == ACTION_WAKE || ctrl == ACTION_WAKE_UNLOCK

    fun wantsKeyguardDismiss(ctrl: Int): Boolean = ctrl == ACTION_WAKE_UNLOCK

    fun sourceName(source: Int): String = when (source) {
        SOURCE_SMS -> "SMS"
        SOURCE_CALL -> "CALL"
        SOURCE_NOTIF -> "NOTIF"
        SOURCE_FCM -> "FCM"
        else -> "SISO"
    }

    fun defaultTitle(source: Int): String = when (source) {
        SOURCE_SMS -> "New message"
        SOURCE_CALL -> "Incoming call"
        SOURCE_NOTIF -> "New notification"
        SOURCE_FCM -> "Push alert"
        else -> "Wake signal"
    }
}
