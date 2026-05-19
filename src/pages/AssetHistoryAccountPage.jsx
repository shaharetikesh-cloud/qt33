import { useEffect, useMemo, useState } from 'react'
import SavedRecordDetailGrid from '../components/SavedRecordDetailGrid'
import SavedRecordTableActions from '../components/SavedRecordTableActions'
import SavedRecordViewModal from '../components/SavedRecordViewModal'
import ReportActions from '../components/reporting/ReportActions'
import { MaintenanceReportView } from '../components/reporting/ReportLayouts'
import { useAuth } from '../context/AuthContext'
import { formatIsoDate } from '../lib/dateUtils'
import {
  MAINTENANCE_TYPES,
  applyMaintenanceHistoryFilters,
  normalizeMaintenanceRows,
  readAssetMasterRecords,
  summarizeMaintenanceRows,
} from '../lib/maintenanceLinking'
import { useMaintenanceDlrRecordView } from '../lib/maintenanceRecordView'
import { triggerReportPrint } from '../lib/savedRecordPrint'
import { resolveTimeRange } from '../lib/timeRange'
import {
  listDlrRecords,
  listMasterRecords,
  loadDlrRecords,
  loadReferenceData,
} from '../lib/unifiedDataService'

const todayIso = formatIsoDate(new Date())

export default function AssetHistoryAccountPage() {
  const { profile, canViewModule } = useAuth()
  const canViewMaintenance = canViewModule('maintenance')
  const [referenceData, setReferenceData] = useState({ substations: [] })
  const [feeders, setFeeders] = useState([])
  const [assets, setAssets] = useState([])
  const [records, setRecords] = useState([])
  const [filters, setFilters] = useState({
    fromDate: todayIso.slice(0, 8) + '01',
    toDate: todayIso,
    feederId: '',
    assetId: '',
    maintenanceType: '',
  })

  useEffect(() => {
    let active = true
    async function bootstrap() {
      const bundle = await loadReferenceData(profile)
      await loadDlrRecords({ moduleName: 'maintenance', profile })
      if (!active) return
      setReferenceData(bundle)
      setFeeders(listMasterRecords('feeders', { profile }))
      setAssets(readAssetMasterRecords())
      setRecords(listDlrRecords({ moduleName: 'maintenance', profile }))
    }
    void bootstrap()
    return () => {
      active = false
    }
  }, [profile])

  const feederById = useMemo(() => new Map(feeders.map((item) => [item.id, item])), [feeders])
  const assetById = useMemo(() => new Map(assets.map((item) => [item.id, item])), [assets])

  const visibleSubstationIds = useMemo(
    () => new Set((referenceData.substations || []).map((item) => item.id)),
    [referenceData.substations],
  )
  const scopedAssets = useMemo(
    () => assets.filter((item) => !visibleSubstationIds.size || visibleSubstationIds.has(item.substationId)),
    [assets, visibleSubstationIds],
  )
  const rows = useMemo(
    () => normalizeMaintenanceRows({ records, assets: scopedAssets, feeders }),
    [feeders, records, scopedAssets],
  )
  const filteredRows = useMemo(
    () => applyMaintenanceHistoryFilters(rows, filters),
    [filters, rows],
  )
  const assetRows = filteredRows.filter((row) => (filters.assetId ? row.assetId === filters.assetId : true))
  const summary = summarizeMaintenanceRows(assetRows)
  const selectedAsset = scopedAssets.find((item) => item.id === filters.assetId) || null
  const selectedFeeder = selectedAsset ? feederById.get(selectedAsset.feederId) : null
  const filteredAssets = scopedAssets.filter((item) =>
    filters.feederId ? item.feederId === filters.feederId : true,
  )

  const {
    viewingRecord,
    viewReport,
    viewDocumentRef,
    viewReportActionsRef,
    openRowView,
    closeRowView,
    viewSubstation,
    settings,
  } = useMaintenanceDlrRecordView({
    records,
    substations: referenceData.substations || [],
  })

  return (
    <div className="page-stack">
      <section className="content-card">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Maintenance account</p>
            <h2>Asset History Account</h2>
          </div>
        </div>
        <div className="details-grid">
          <div>
            <label htmlFor="asset-account-from">From</label>
            <input
              id="asset-account-from"
              type="date"
              value={filters.fromDate}
              onChange={(event) =>
                setFilters((current) => ({ ...current, fromDate: event.target.value }))
              }
            />
          </div>
          <div>
            <label htmlFor="asset-account-to">To</label>
            <input
              id="asset-account-to"
              type="date"
              value={filters.toDate}
              onChange={(event) =>
                setFilters((current) => ({ ...current, toDate: event.target.value }))
              }
            />
          </div>
          <div>
            <label htmlFor="asset-account-feeder">Feeder</label>
            <select
              id="asset-account-feeder"
              value={filters.feederId}
              onChange={(event) =>
                setFilters((current) => ({
                  ...current,
                  feederId: event.target.value,
                  assetId: '',
                }))
              }
            >
              <option value="">All feeders</option>
              {feeders.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="asset-account-asset">Asset</label>
            <select
              id="asset-account-asset"
              value={filters.assetId}
              onChange={(event) =>
                setFilters((current) => ({ ...current, assetId: event.target.value }))
              }
            >
              <option value="">All assets</option>
              {filteredAssets.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="asset-account-type">Maintenance type</label>
            <select
              id="asset-account-type"
              value={filters.maintenanceType}
              onChange={(event) =>
                setFilters((current) => ({ ...current, maintenanceType: event.target.value }))
              }
            >
              <option value="">All types</option>
              {MAINTENANCE_TYPES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      <section className="content-card">
        <div className="details-grid">
          <article className="detail-card">
            <small>Asset name</small>
            <strong>{selectedAsset?.name || 'All assets'}</strong>
          </article>
          <article className="detail-card">
            <small>Linked feeder</small>
            <strong>{selectedFeeder?.name || '-'}</strong>
          </article>
          <article className="detail-card">
            <small>Total maintenance count</small>
            <strong>{summary.totalCount}</strong>
          </article>
          <article className="detail-card">
            <small>Part change count</small>
            <strong>{summary.partChangeCount}</strong>
          </article>
          <article className="detail-card">
            <small>Last maintenance date</small>
            <strong>{summary.lastMaintenanceDate}</strong>
          </article>
        </div>
      </section>

      <section className="content-card">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Saved records</p>
            <h2>Maintenance entries</h2>
          </div>
        </div>
        <div className="table-shell">
          <table className="simple-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Time</th>
                <th>Maintenance type</th>
                <th>Duration</th>
                <th>Part changed</th>
                <th>Part name</th>
                <th>Remark</th>
                <th>Done by</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {assetRows.map((row) => (
                <tr key={row.id}>
                  <td>{row.operationalDate || '-'}</td>
                  <td>{row.time || '-'}</td>
                  <td>{row.maintenanceType || '-'}</td>
                  <td>{row.durationLabel || '-'}</td>
                  <td>{row.partChanged ? 'Yes' : 'No'}</td>
                  <td>{row.partName || '-'}</td>
                  <td>{row.remark || row.workDetail || '-'}</td>
                  <td>{row.doneBy || '-'}</td>
                  <td>
                    <SavedRecordTableActions
                      onView={() => openRowView(row)}
                      showEdit={false}
                      showDelete={false}
                      disableView={!canViewMaintenance}
                    />
                  </td>
                </tr>
              ))}
              {!assetRows.length ? (
                <tr>
                  <td colSpan={9}>No linked maintenance entries found.</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      <SavedRecordViewModal
        open={Boolean(viewingRecord && viewReport)}
        title="Asset maintenance entry (read-only)"
        onClose={closeRowView}
        onPrint={() => triggerReportPrint(viewReportActionsRef)}
        printPanel={
          viewReport ? (
            <>
              <div ref={viewReportActionsRef}>
                <ReportActions
                  documentRef={viewDocumentRef}
                  filenameBase={`asset-maintenance-${viewingRecord?.operationalDate || 'record'}`}
                  orientation={viewReport.orientation}
                  jsonData={viewReport}
                  csvRows={viewReport.rows}
                  workbookSheets={[{ name: viewReport.title, rows: viewReport.rows }]}
                />
              </div>
              <MaintenanceReportView
                documentRef={viewDocumentRef}
                report={viewReport}
                footerText={settings.companyProfile.reportFooter}
              />
            </>
          ) : null
        }
      >
        {viewingRecord ? (
          <SavedRecordDetailGrid
            fields={[
              { label: 'Date', value: viewingRecord.operationalDate },
              {
                label: 'Substation',
                value: viewSubstation?.name || viewingRecord.substationId,
              },
              {
                label: 'Feeder',
                value: feederById.get(viewingRecord.payload?.feederId || '')?.name,
              },
              {
                label: 'Asset',
                value: assetById.get(viewingRecord.payload?.assetId || '')?.name
                  || viewingRecord.payload?.assetName,
              },
              { label: 'Type', value: viewingRecord.payload?.maintenanceType },
              { label: 'From', value: resolveTimeRange(viewingRecord.payload || {}).fromTime },
              { label: 'To', value: resolveTimeRange(viewingRecord.payload || {}).toTime },
              {
                label: 'Duration',
                value: resolveTimeRange(viewingRecord.payload || {}).durationLabel,
              },
              {
                label: 'Part changed',
                value: viewingRecord.payload?.partChanged ? 'Yes' : 'No',
              },
              { label: 'Part name', value: viewingRecord.payload?.partName },
              { label: 'Work detail', value: viewingRecord.payload?.workDetail },
              { label: 'Remark', value: viewingRecord.payload?.remark },
              { label: 'Done by', value: viewingRecord.payload?.doneBy },
            ]}
          />
        ) : null}
      </SavedRecordViewModal>
    </div>
  )
}

