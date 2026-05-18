export function getSubstationLabel(substation = {}) {
  return (
    String(
      substation?.name ||
        substation?.substation_name ||
        substation?.display_name ||
        substation?.code ||
        '',
    ).trim() || ''
  )
}

export function buildSubstationNameMap(substations = []) {
  const map = {}
  for (const substation of substations) {
    const id = String(substation?.id || substation?.recordId || '').trim()
    if (!id) {
      continue
    }
    const label = getSubstationLabel(substation)
    if (label) {
      map[id] = label
    }
  }
  return map
}

export function getSubstationDisplayName(user, substationMap = {}) {
  const id = String(user?.substation_id || user?.substationId || '').trim()
  if (!id) {
    return 'Not assigned'
  }
  return substationMap[id] || String(user?.substation_name || '').trim() || 'Unknown substation'
}
