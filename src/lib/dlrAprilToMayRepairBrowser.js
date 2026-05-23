/**
 * Browser-only helpers: backup export, audit, dry-run, local IDB apply.
 * Use from DevTools after login. Does not push to cloud unless sync runs later.
 */
import { wrapBackupSnapshot, collectIdbBackupData } from './backupRestore.js'
import { getDeviceId } from './clientIdentity.js'
import { firebaseAuth } from './firebase.js'
import { idbListRecords, idbPutRecord, idbQueueUpsert } from './indexedDb.js'
import { readScope, writeScope } from './storageAdapter.js'
import {
  applyAprilToMayRepairToCollection,
  auditDlrRecords,
  dryRunAprilToMayRepair,
} from './dlrAprilToMayRepair.js'

const DLR_SCOPE = 'dlr-records'

function unwrapIdbDlrRows(rows = []) {
  return rows
    .filter((row) => !row.deleted)
    .map((row) => ({
      ...(row.payload || {}),
      id: row.id,
      updated_at: row.updated_at,
      updatedAt: row.updated_at,
      client_updated_at: row.client_updated_at,
      server_received_at: row.server_received_at || '',
      sync_status: row.sync_status || '',
    }))
}

export async function loadDlrRecordsFromBrowser() {
  const rows = await idbListRecords(DLR_SCOPE)
  return unwrapIdbDlrRows(rows)
}

export async function exportRepairBackupFromBrowser(filename = '') {
  const data = await collectIdbBackupData()
  const snapshot = wrapBackupSnapshot(data, {
    appVersion: 'dlr-repair-pre-export',
    exportedAt: new Date().toISOString(),
  })
  const name =
    filename ||
    `qt33-dlr-backup-pre-repair-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  URL.revokeObjectURL(url)
  return { filename: name, counts: snapshot.counts }
}

export async function auditDlrRecordsFromBrowser(options = {}) {
  const records = await loadDlrRecordsFromBrowser()
  return auditDlrRecords(records, options)
}

export async function dryRunAprilToMayRepairFromBrowser(options = {}) {
  const records = await loadDlrRecordsFromBrowser()
  return dryRunAprilToMayRepair(records, options)
}

function mergeDlrLocalStorage(existing = [], incoming = []) {
  const map = new Map(existing.map((item) => [item.id, item]))
  for (const item of incoming) {
    if (item?.id) {
      map.set(item.id, { ...(map.get(item.id) || {}), ...item })
    }
  }
  return Array.from(map.values())
}

export async function applyAprilToMayRepairLocal(options = {}) {
  if (options.confirm !== true) {
    throw new Error('Local apply blocked: pass { confirm: true } after reviewing dry-run.')
  }

  const records = await loadDlrRecordsFromBrowser()
  const result = applyAprilToMayRepairToCollection(records, options)
  const authUserId = String(firebaseAuth?.currentUser?.uid || '').trim()
  const now = new Date().toISOString()
  const deviceId = getDeviceId()

  for (const action of result.plan.actions) {
    const clone = action.clone
    const idbRow = {
      id: clone.id,
      payload: clone.payload || clone,
      sync_status: 'pending',
      updated_at: now,
      client_updated_at: now,
      server_received_at: '',
      updated_by: authUserId,
      device_id: deviceId,
      version: 1,
      deleted: false,
      operation_type: 'create',
    }
    await idbPutRecord(DLR_SCOPE, idbRow)
    await idbQueueUpsert(DLR_SCOPE, idbRow)
  }

  const clonesForMirror = result.plan.actions.map((action) => {
    const clone = action.clone
    return {
      ...clone.payload,
      id: clone.id,
      moduleName: 'daily_log',
      operationalDate: clone.operationalDate,
      substationId: clone.substationId,
      updated_at: now,
      updatedAt: now,
    }
  })

  writeScope(DLR_SCOPE, mergeDlrLocalStorage(readScope(DLR_SCOPE, []), clonesForMirror))

  return {
    ...result,
    localWrites: result.created.length,
    message:
      'Clones written to IndexedDB (pending sync) and localStorage mirror. April sources unchanged. Reload Daily Log.',
  }
}

export function attachDlrRepairDevTools() {
  if (typeof window === 'undefined') {
    return
  }
  window.__qt33DlrRepair = {
    exportBackup: exportRepairBackupFromBrowser,
    audit: auditDlrRecordsFromBrowser,
    dryRun: dryRunAprilToMayRepairFromBrowser,
    applyLocal: applyAprilToMayRepairLocal,
  }
}
