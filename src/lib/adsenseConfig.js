/** Google AdSense publisher ID (also in index.html script). */
export const ADSENSE_CLIENT = 'ca-pub-2550659541295125'

/**
 * Optional manual display ad slot IDs from AdSense → Ads → By ad unit.
 * When empty, only Auto ads (head script) run; manual placeholders stay hidden.
 */
export const ADSENSE_SLOTS = {
  publicGuide: String(import.meta.env.VITE_ADSENSE_SLOT_PUBLIC_GUIDE || '').trim(),
  dashboard: String(import.meta.env.VITE_ADSENSE_SLOT_DASHBOARD || '').trim(),
  reports: String(import.meta.env.VITE_ADSENSE_SLOT_REPORTS || '').trim(),
  savedRecords: String(import.meta.env.VITE_ADSENSE_SLOT_SAVED_RECORDS || '').trim(),
}
