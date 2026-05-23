/**
 * Backward-compatible reads when public.substations.is_active is not deployed yet.
 * Only is_active === false blocks access; missing column/field treats row as active.
 */

export function isMissingSubstationIsActiveColumnError(error) {
  if (!error) {
    return false
  }
  const code = String(error.code || '')
  const message = String(error.message || '').toLowerCase()
  return (
    code === '42703' ||
    (message.includes('is_active') && message.includes('does not exist'))
  )
}

export function logSubstationSchemaFallback(context = '') {
  if (!import.meta.env?.DEV) {
    return
  }
  console.info('[substations:schema-fallback] is_active missing; treating as active', {
    context: context || 'substations-select',
  })
}

export function withDefaultSubstationIsActive(row) {
  if (!row || typeof row !== 'object') {
    return row
  }
  return {
    ...row,
    is_active: row.is_active === false ? false : true,
  }
}

export function withDefaultSubstationIsActiveList(rows) {
  if (!Array.isArray(rows)) {
    return []
  }
  return rows.map((row) => withDefaultSubstationIsActive(row))
}

/**
 * Run a substations select that includes is_active; retry without the column on 42703.
 */
export async function querySubstationsWithIsActiveFallback(
  runSelect,
  { context = 'substations-select' } = {},
) {
  const primary = await runSelect(true)
  if (!primary.error) {
    return {
      data: withDefaultSubstationIsActiveList(primary.data),
      error: null,
      usedFallback: false,
    }
  }

  if (!isMissingSubstationIsActiveColumnError(primary.error)) {
    return { data: primary.data, error: primary.error, usedFallback: false }
  }

  logSubstationSchemaFallback(context)
  const fallback = await runSelect(false)
  if (fallback.error) {
    return { data: fallback.data, error: fallback.error, usedFallback: true }
  }

  return {
    data: withDefaultSubstationIsActiveList(fallback.data),
    error: null,
    usedFallback: true,
  }
}

export async function querySubstationMaybeSingleWithIsActiveFallback(
  supabase,
  substationId,
  columnsWithActive,
  columnsWithoutActive,
  { context = 'substation-by-id' } = {},
) {
  let usedFallback = false
  let primary = await supabase
    .from('substations')
    .select(columnsWithActive)
    .eq('id', substationId)
    .maybeSingle()

  if (primary.error && isMissingSubstationIsActiveColumnError(primary.error)) {
    logSubstationSchemaFallback(context)
    usedFallback = true
    primary = await supabase
      .from('substations')
      .select(columnsWithoutActive)
      .eq('id', substationId)
      .maybeSingle()
  }

  if (primary.error) {
    return { data: null, error: primary.error, usedFallback }
  }

  return {
    data: primary.data ? withDefaultSubstationIsActive(primary.data) : null,
    error: null,
    usedFallback,
  }
}
