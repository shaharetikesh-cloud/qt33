import { BUILD_MARKER_ID, logAppProfileMarker } from './appProfile'

/** Shipped build marker — bump when deploying profile-specific mobile builds. */
export const BUILD_COMMIT = BUILD_MARKER_ID

export const BUILD_MARKER = `Build commit: ${BUILD_COMMIT}`

logAppProfileMarker()

if (typeof console !== 'undefined') {
  console.info('[qt33-build]', BUILD_MARKER)
}
