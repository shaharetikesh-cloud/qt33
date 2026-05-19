/** Shipped build marker — bump when deploying web or offline releases. */
export const BUILD_COMMIT =
  import.meta.env.MODE === 'offline'
    ? 'offline-saved-record-view-print-actions-fix'
    : 'web-login-intro-qt33-setup-guide-fix'

export const BUILD_MARKER = `Build commit: ${BUILD_COMMIT}`

if (typeof console !== 'undefined') {
  console.info('[qt33-build]', BUILD_MARKER)
}
