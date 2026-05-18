/** Shipped build marker — bump when deploying user-create / substation fixes. */
export const BUILD_COMMIT = 'real-email-substation-name-user-visibility-fix'

export const BUILD_MARKER = `Build commit: ${BUILD_COMMIT}`

if (typeof console !== 'undefined') {
  console.info('[qt33-build]', BUILD_MARKER)
}
