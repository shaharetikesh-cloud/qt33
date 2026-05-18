import {
  buildCanonicalBackupData,
  mergeBackupData,
  sanitizeForExport,
  validateBackupSnapshot,
  wrapBackupSnapshot,
} from '../src/lib/backupRestore.js'

const sample = buildCanonicalBackupData({
  masters: {
    divisions: [{ id: 'div-1', name: 'Division A', code: 'D1' }],
    feeders: [
      { id: 'fdr-1', name: 'Feeder 1', code: 'F1', substationId: 'ss-1' },
      { id: 'fdr-2', name: 'Feeder 2', code: 'F2', substationId: 'ss-1' },
    ],
  },
  substations: [{
    id: 'ss-1',
    name: 'Substation A',
    code: 'SS1',
    circle: 'Circle 1',
    subDivision: 'Subdiv 1',
  }],
  dlrRecords: [{
    id: 'dlr-1',
    substationId: 'ss-1',
    operationalDate: '2026-05-01',
    moduleName: 'daily_log',
    payload: {
      interruptions: [{ id: 'int-1', faultType: 'OC' }],
      meterChangeEvents: [{ id: 'mc-1' }],
      readings: {
        'fdr-1': { kwh: 100, amp: 12 },
      },
    },
  }],
  settings: { companyProfile: { companyName: 'Test' } },
  userSubstationMappings: [],
})

const wrapped = wrapBackupSnapshot(sample, { appVersion: 'test' })
const validation = validateBackupSnapshot(wrapped)

if (!validation.ok) {
  console.error('validation failed', validation.errors)
  process.exit(1)
}

const stripped = sanitizeForExport({
  password: 'secret',
  token: 'abc',
  nested: { accessToken: 'x' },
  safe: 'ok',
})
if (stripped.password || stripped.token || stripped.nested?.accessToken) {
  console.error('sanitize failed')
  process.exit(1)
}

const merged = mergeBackupData(sample, {
  dlrRecords: [{ id: 'dlr-2', substationId: 'ss-1', operationalDate: '2026-05-02', moduleName: 'daily_log', payload: {} }],
})
if (merged.dlrRecords.length !== 2) {
  console.error('merge failed', merged.dlrRecords.length)
  process.exit(1)
}

console.log('backup-restore unit checks passed', validation.counts)
process.exit(0)
