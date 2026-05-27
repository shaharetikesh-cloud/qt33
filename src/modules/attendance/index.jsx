import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { getAttendanceUser } from './lib/qt33UserAdapter'
import AttendanceApp from './AttendanceApp'

const LS_ADMIN_SUBSTATION_KEY = 'qt33_attendance_admin_selected_substation'

const ALLOW_OFFLINE_NO_LOGIN =
  import.meta.env.VITE_ATTENDANCE_ALLOW_OFFLINE_NO_LOGIN === 'true'

const OFFLINE_USER_CONTEXT = Object.freeze({
  ready: true,
  userId: 'offline_admin',
  email: '',
  role: 'offline_admin',
  isMainAdmin: true,
  isSubstationAdmin: false,
  isOfflineMode: true,
  substationId: 'offline',
  substationName: 'Offline Attendance',
  createdBy: '',
  assignments: [],
})

function useSubstationList() {
  const authCtx = useAuth()
  const isSupabaseMode = authCtx.backendMode === 'supabase'
  const [substations, setSubstations] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      setLoading(true)
      try {
        if (isSupabaseMode) {
          const { supabase: client } = await import('../../lib/supabase')
          if (client) {
            const { data } = await client.from('substations').select('id, name, code').order('name')
            if (!cancelled && data) setSubstations(data)
          }
        }
      } catch {
        // Supabase unavailable — fall back to empty list
      }
      if (!cancelled) setLoading(false)
    }
    load()
    return () => { cancelled = true }
  }, [isSupabaseMode])

  return { substations, loading, isSupabaseMode }
}

function AdminSubstationPicker({ userCtx, onSelect }) {
  const { substations, loading, isSupabaseMode } = useSubstationList()
  const [selected, setSelected] = useState(() =>
    localStorage.getItem(LS_ADMIN_SUBSTATION_KEY) || ''
  )

  const validSelection = useMemo(
    () => selected && substations.some((s) => s.id === selected),
    [selected, substations]
  )

  useEffect(() => {
    if (validSelection) {
      localStorage.setItem(LS_ADMIN_SUBSTATION_KEY, selected)
    }
  }, [validSelection, selected])

  useEffect(() => {
    const stored = localStorage.getItem(LS_ADMIN_SUBSTATION_KEY)
    if (stored && substations.some((s) => s.id === stored)) {
      onSelect(stored, substations.find((s) => s.id === stored)?.name || '')
    }
  }, [substations, onSelect])

  const handleConfirm = () => {
    if (!selected) return
    const match = substations.find((s) => s.id === selected)
    localStorage.setItem(LS_ADMIN_SUBSTATION_KEY, selected)
    onSelect(selected, match?.name || '')
  }

  const renderEmptyState = () => {
    if (!isSupabaseMode) {
      return (
        <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/30">
          <p className="text-sm font-medium text-amber-800 dark:text-amber-300">
            Substation list is not available in this mode.
          </p>
          <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
            Please enable connected backend mode or login with a substation-assigned user to use Attendance.
          </p>
        </div>
      )
    }
    return (
      <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
        No substations found. Create a substation in QT33 first, then return here.
      </div>
    )
  }

  return (
    <div className="flex items-center justify-center min-h-[60vh] p-4">
      <div className="w-full max-w-lg rounded-2xl border border-blue-200 bg-white p-8 shadow-lg dark:border-slate-700 dark:bg-slate-900">
        <div className="mb-1 text-xs font-semibold uppercase tracking-widest text-blue-500">Main Admin</div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
          Select a substation for Attendance
        </h2>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
          As main admin you can manage attendance for any substation.
          Choose which substation to work with.
        </p>

        {loading ? (
          <p className="mt-6 text-sm text-slate-400">Loading substations…</p>
        ) : substations.length === 0 ? (
          renderEmptyState()
        ) : (
          <>
            <select
              className="mt-5 block w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-900 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
            >
              <option value="">— Choose substation —</option>
              {substations.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}{s.code ? ` (${s.code})` : ''}
                </option>
              ))}
            </select>
            <button
              className="mt-4 w-full rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white shadow hover:bg-blue-700 disabled:opacity-40"
              disabled={!selected}
              onClick={handleConfirm}
            >
              Open Attendance for this substation
            </button>
          </>
        )}
        <p className="mt-4 text-xs text-slate-400 dark:text-slate-500">
          Logged in as {userCtx.email || 'Main Admin'} (Main Admin)
        </p>
      </div>
    </div>
  )
}

export default function AttendanceAppWrapper() {
  const authCtx = useAuth()
  const userCtx = getAttendanceUser(authCtx)

  const [adminSubstationId, setAdminSubstationId] = useState('')
  const [adminSubstationName, setAdminSubstationName] = useState('')

  const handleAdminSelect = useMemo(
    () => (id, name) => {
      setAdminSubstationId(id)
      setAdminSubstationName(name)
    },
    []
  )

  const handleAdminChange = () => {
    setAdminSubstationId('')
    setAdminSubstationName('')
    localStorage.removeItem(LS_ADMIN_SUBSTATION_KEY)
  }

  if (userCtx.loading) {
    return (
      <div className="attendance-module flex items-center justify-center min-h-[60vh]">
        <p className="text-gray-500 text-lg">Loading attendance…</p>
      </div>
    )
  }

  // --- Offline / no-login fallback ---
  const useOfflineMode = !userCtx.ready && ALLOW_OFFLINE_NO_LOGIN

  if (!userCtx.ready && !useOfflineMode) {
    return (
      <div className="attendance-module flex items-center justify-center min-h-[60vh]">
        <div className="bg-yellow-50 border border-yellow-300 rounded-lg p-6 max-w-md text-center">
          <p className="text-yellow-800 font-medium text-lg">
            Please login through QT33 to use Attendance.
          </p>
        </div>
      </div>
    )
  }

  if (userCtx.ready && userCtx.error) {
    return (
      <div className="attendance-module flex items-center justify-center min-h-[60vh]">
        <div className="bg-orange-50 border border-orange-300 rounded-lg p-6 max-w-md text-center">
          <p className="text-orange-800 font-medium text-lg">
            {userCtx.error}
          </p>
        </div>
      </div>
    )
  }

  // Offline mode — bypass substation picker, use fixed offline context
  if (useOfflineMode) {
    return (
      <div className="attendance-module">
        <AttendanceApp qt33UserContext={OFFLINE_USER_CONTEXT} />
      </div>
    )
  }

  // Main admin in connected mode — require substation selection
  if (userCtx.isMainAdmin && !userCtx.isOfflineMode && !adminSubstationId) {
    return (
      <div className="attendance-module">
        <AdminSubstationPicker userCtx={userCtx} onSelect={handleAdminSelect} />
      </div>
    )
  }

  const effectiveCtx = userCtx.isMainAdmin && !userCtx.isOfflineMode
    ? { ...userCtx, substationId: adminSubstationId, substationName: adminSubstationName }
    : userCtx

  return (
    <div className="attendance-module">
      <AttendanceApp
        qt33UserContext={effectiveCtx}
        onAdminChangeSubstation={
          userCtx.isMainAdmin && !userCtx.isOfflineMode ? handleAdminChange : undefined
        }
      />
    </div>
  )
}
