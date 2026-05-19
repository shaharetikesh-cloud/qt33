/** @typedef {'create' | 'edit' | 'view'} RecordMode */

export const RECORD_MODE = {
  CREATE: 'create',
  EDIT: 'edit',
  VIEW: 'view',
}

/** @param {RecordMode | string} mode */
export function isRecordViewMode(mode) {
  return mode === RECORD_MODE.VIEW
}

/**
 * @param {RecordMode | string} mode
 * @param {boolean} canCreate
 * @param {boolean} canEdit
 * @param {string} selectedRecordId
 */
export function canWriteInRecordMode(mode, canCreate, canEdit, selectedRecordId) {
  if (isRecordViewMode(mode)) {
    return false
  }
  return selectedRecordId ? canEdit : canCreate
}
