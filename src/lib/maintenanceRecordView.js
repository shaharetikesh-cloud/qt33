import { useMemo, useRef, useState } from 'react'
import { buildMaintenanceReport } from './reportData'
import { getSettingsBundle } from './unifiedDataService'

/** Shared view/print state for feeder & asset history account pages. */
export function useMaintenanceDlrRecordView({ records, substations }) {
  const [viewingRecord, setViewingRecord] = useState(null)
  const viewDocumentRef = useRef(null)
  const viewReportActionsRef = useRef(null)
  const recordsById = useMemo(
    () => new Map(records.map((record) => [record.id, record])),
    [records],
  )
  const settings = getSettingsBundle()
  const viewSubstation = substations.find((item) => item.id === viewingRecord?.substationId)
  const viewReport = useMemo(() => {
    if (!viewingRecord) {
      return null
    }
    return buildMaintenanceReport({
      companyProfile: settings.companyProfile,
      substation: viewSubstation,
      records: [viewingRecord],
      fromDate: viewingRecord.operationalDate,
      toDate: viewingRecord.operationalDate,
    })
  }, [settings.companyProfile, viewSubstation, viewingRecord])

  function openRowView(row) {
    const record = recordsById.get(row.id)
    if (record) {
      setViewingRecord(record)
    }
  }

  function closeRowView() {
    setViewingRecord(null)
  }

  return {
    viewingRecord,
    viewReport,
    viewDocumentRef,
    viewReportActionsRef,
    openRowView,
    closeRowView,
    viewSubstation,
    settings,
  }
}
