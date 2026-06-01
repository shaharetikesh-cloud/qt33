const NON_ERP_OUTBOX_SCOPES = new Set(['attendance_records'])

export function getOutboxOperationScope(operation = {}) {
  return String(operation?.entity_type || operation?.scope || '').trim()
}

export function isErpOutboxOperation(operation = {}) {
  const scope = getOutboxOperationScope(operation)
  return !NON_ERP_OUTBOX_SCOPES.has(scope)
}
