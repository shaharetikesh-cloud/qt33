/** Phase 6: subscription/plan gating disabled — access is RBAC + approval + substation only. */
export const SUBSCRIPTION_GATING_ENABLED = false

export function getSubscriptionAccessState(profile) {
  return {
    blocked: false,
    state: profile ? 'active' : 'unknown',
    message: '',
    trialEndsAt: null,
    daysRemaining: 0,
  }
}
