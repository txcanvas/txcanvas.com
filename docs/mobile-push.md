# Verify a push on a phone

Use [Bridge history](https://txcanvas.com/#bridge-history) on the device that will receive alerts. Installation and notification access are optional. The test uses a temporary browser subscription, with no wallet, blockchain request or transfer.

## Prepare the device

- **iOS or iPadOS 16.4 and later** — In Safari, use Share → [Add to Home Screen](https://support.apple.com/guide/iphone/iphea86e5236/ios). Enable **Open as Web App** when shown. Launch TxCanvas from the new icon and open **Bridge → Bridge history**. Grant notification permission inside the [Home Screen app](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/). Use the same installation to enroll each transfer.
- **Android** — Open the site in Chrome. You can use the browser or [install TxCanvas](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=en) from its menu. Check the site's notification setting and the system permission for the browser or app. If notifications were blocked, allow them in settings before returning.

## Check a real notification

1. Find **Test this device**, review the subscription consent and choose **Send test push**. Allow notifications at the prompt. Keep the app installed and close the site after registration. The test expires after 15 minutes.
2. Look for **TxCanvas · Test notification**. Provider acceptance or a browser display acknowledgement alone cannot show that the system displayed it to you.
3. Tap the notification itself. Expect **Device notification test**, **Test details opened** and a server tap confirmation with the opening time. If the confirmation is delayed, check connectivity and choose **Refresh notification**. Opening history normally cannot acknowledge a tap.
4. Choose **Manage push test** and **Clear push test**. A test is independent of saved transfers. Record device model, OS, browser version, launch mode, display, click and destination separately. Avoid storing subscription URLs, credentials, private transaction details or screenshots containing those values.

## Check delivery navigation

Use an existing watch for a transfer you already intended to follow. Never send funds solely for a notification test. Enroll via [background push](bridge-history.md#background-push) and keep history on this device. Tap the delivery alert and compare **Transfer details** with the original route, source transaction and destination receipt. **View in history** selects that record. Confirm the receipt separately. Tapping alone cannot authorize a check or change a saved hash.

Repeat with the app already open on an unfinished draft. Dismissing the details panel should leave the draft intact. If the record has expired, was removed or belongs to a different browser installation, the panel should show that the notice is unavailable. Legacy notices may open the list. A failed status lookup can be retried without resubmitting anything.

## Automated coverage

`tests/mobile-install.spec.ts` exercises install metadata, platform guidance and permission states. `tests/mobile-notice.spec.ts` checks cold launch, app reuse, exact selection, failure recovery, expiry and device isolation with synthetic transfers. `tests/bridge-push.spec.ts` dispatches synthetic service worker events. Emulation does not test Apple or Android delivery, OS lock screens or physical taps. Mark a device as verified only after observing the physical steps on it.
