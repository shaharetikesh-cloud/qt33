import React, { useEffect, useMemo, useRef, useState } from 'react';
import './styles.css';
import {
  BarChart3,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Lock,
  LogOut,
  Menu,
  Moon,
  Palette,
  Printer,
  RotateCcw,
  Save,
  Search,
  Settings,
  Shield,
  Smartphone,
  Sun,
  Trash2,
  Upload,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import jsPDF from 'jspdf';
import * as XLSX from 'xlsx';
import XLSXStyle from 'xlsx-js-style';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import {
  buildAttendanceDateRange,
  persistAttendanceCellChange,
  syncAttendanceForSubstation,
} from './lib/attendancePersist';
import { isAttendanceSupabaseSyncEnabled } from './lib/attendanceConfig';
import { listAttendanceLocalRecords } from './lib/attendanceLocalStore';
import { applyAttendanceLocalRecordsToState } from './lib/attendanceStateHydration.js';
import './styles.css';
import {
  ADMIN_EMAIL,
  DEFAULT_ADMIN_PASSWORD,
  SINGLE_USER_OFFLINE_MODE,
  employeeTypes,
  designationsByType,
  attendanceValues,
  weekDays,
  monthNames,
  monthShortNames,
  overtimeCategoryOptions,
  roles,
  defaultRemarkText,
  PRINT_SHEET_WIDTH,
  themeOptions,
  initialSettings,
  starterMasters,
  starterEmployees,
} from './lib/constants';
import {
  makeId,
  daysInMonth,
  dateKey,
  dayName,
  isBeforeJoining,
  serviceText,
  getName,
  toSlugPart,
  shiftPatternForLogic,
  dutyShiftForDay,
  isNightShiftValue,
  nightShiftCount,
  formatDateDash,
  leaveRemarkLabel,
  autoLeaveRemarksForEmployee,
  buildAutoLeaveRemarks,
  getNightAllowanceRows,
  sha256,
  isMainAdmin,
  canAccessMasterRecord,
  canAccessEmployee,
  canAccessAttendanceRecord,
  canAccessOvertimeStatement,
  canViewAuditLog,
  filteredMastersForUser,
  parseTimeToMinutes,
  hoursBetweenDecimal,
  formatHoursDisplay,
  formatDisplayDate,
  attendanceWorkedCodes,
  subDivisionNameForSubstation,
  substationCodeLabel,
  sumOvertimeHours,
  findDuplicateOvertimeDates,
  buildOvertimeSuggestions,
  generateAttendanceCells,
  generateShiftChart,
  attendanceTotals,
  remarksFor,
  finalRemarkText,
  printSampleRemarkBody,
  migrateOwnershipState,
} from './lib/utils';

async function seedState() {
  const passwordHash = await sha256(DEFAULT_ADMIN_PASSWORD);
  return {
    users: [
      {
        id: 'user-main-admin',
        name: 'Main Admin',
        email: ADMIN_EMAIL,
        role: 'Main Admin',
        passwordHash,
        forcePasswordChange: true,
        assignments: { officeIds: [], divisionIds: [], subdivisionIds: [], sectionIds: [], substationIds: [] },
        active: true,
      },
    ],
    ...starterMasters,
    employees: starterEmployees,
    attendanceMonths: [],
    overtimeStatements: [],
    auditLogs: [],
    settings: initialSettings,
  };
}

const LS_STATE_KEY = 'qt33_attendance_state';

function scopedStateKey(substationId) {
  if (!substationId) return `${LS_STATE_KEY}_unscoped`;
  return `${LS_STATE_KEY}_${substationId}`;
}

function detectOldUnscopedData(substationId) {
  if (!substationId) return false;
  try {
    const raw = localStorage.getItem(LS_STATE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    const hasData =
      (parsed.employees && parsed.employees.length > 0) ||
      (parsed.attendanceMonths && parsed.attendanceMonths.length > 0) ||
      (parsed.overtimeStatements && parsed.overtimeStatements.length > 0);
    return hasData;
  } catch {
    return false;
  }
}

function migrateOldDataToScoped(substationId) {
  if (!substationId) return null;
  try {
    const raw = localStorage.getItem(LS_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    localStorage.setItem(scopedStateKey(substationId), raw);
    localStorage.setItem(`${LS_STATE_KEY}_migrated_from_global`, new Date().toISOString());
    localStorage.removeItem(LS_STATE_KEY);
    return parsed;
  } catch {
    return null;
  }
}

function usePersistentState(substationId) {
  const [state, setState] = useState(null);
  const [migrationPending, setMigrationPending] = useState(false);
  const stateKeyRef = useRef(scopedStateKey(substationId));

  useEffect(() => {
    stateKeyRef.current = scopedStateKey(substationId);
  }, [substationId]);

  useEffect(() => {
    const boot = async () => {
      const key = scopedStateKey(substationId);
      const saved = localStorage.getItem(key);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (!Array.isArray(parsed.overtimeStatements)) parsed.overtimeStatements = [];
        setState(migrateOwnershipState(parsed));
      } else if (detectOldUnscopedData(substationId)) {
        setMigrationPending(true);
        const fallback = await seedState();
        setState(fallback);
      } else {
        setState(await seedState());
      }
    };
    boot();
  }, [substationId]);

  useEffect(() => {
    if (state) localStorage.setItem(stateKeyRef.current, JSON.stringify(state));
  }, [state]);

  const acceptMigration = () => {
    const migrated = migrateOldDataToScoped(substationId);
    if (migrated) {
      if (!Array.isArray(migrated.overtimeStatements)) migrated.overtimeStatements = [];
      setState(migrateOwnershipState(migrated));
    }
    setMigrationPending(false);
  };

  const dismissMigration = () => {
    setMigrationPending(false);
  };

  return [state, setState, { migrationPending, acceptMigration, dismissMigration }];
}

export default function AttendanceApp({ qt33UserContext, onAdminChangeSubstation }) {
  const embeddedQt33 = Boolean(qt33UserContext?.ready);
  const scopeSubstationId = embeddedQt33 ? (qt33UserContext.substationId || '') : '';
  const [state, setState, migration] = usePersistentState(scopeSubstationId);
  const [currentUserId, setCurrentUserId] = useState(localStorage.getItem('qt33_attendance_current_user') || '');
  const [loggedOut, setLoggedOut] = useState(localStorage.getItem('qt33_attendance_logged_out') === '1');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [backHintVisible, setBackHintVisible] = useState(false);
  const [providerError, setProviderError] = useState('');
  const viewHistoryRef = useRef([]);
  const lastBackPressRef = useRef(0);
  const isAndroidApp = Capacitor.getPlatform() === 'android';
  const isNativeApp = Capacitor.isNativePlatform();
  const defaultView = isNativeApp ? 'home' : 'dashboard';
  const allowedViews = new Set(['home', 'dashboard', 'overtime', 'attendance', 'employees', 'masters', 'users', 'approvals', 'settings']);
  const savedView = localStorage.getItem('qt33_attendance_current_view');
  const initialView = savedView && allowedViews.has(savedView) ? savedView : defaultView;
  const [view, setView] = useState(initialView);
  const attendanceSyncHydratedKeyRef = useRef('');

  const qt33MappedUser = useMemo(() => {
    if (!embeddedQt33 || !qt33UserContext) return null;
    return {
      id: `qt33_${qt33UserContext.userId}`,
      name: qt33UserContext.email?.split('@')[0] || 'QT33 User',
      email: qt33UserContext.email || '',
      role: qt33UserContext.isMainAdmin ? 'Main Admin' : 'Office Admin',
      active: true,
      forcePasswordChange: false,
      assignments: {
        officeIds: [],
        divisionIds: [],
        subdivisionIds: [],
        sectionIds: [],
        substationIds: qt33UserContext.substationId ? [qt33UserContext.substationId] : [],
      },
    };
  }, [embeddedQt33, qt33UserContext]);

  useEffect(() => {
    if (!embeddedQt33 || !qt33MappedUser || !state) return;
    const exists = state.users.some((u) => u.id === qt33MappedUser.id);
    if (!exists) {
      setState((prev) => ({
        ...prev,
        users: [qt33MappedUser, ...prev.users.filter((u) => !u.id.startsWith('qt33_'))],
      }));
    }
    if (currentUserId !== qt33MappedUser.id) {
      setCurrentUserId(qt33MappedUser.id);
      setLoggedOut(false);
    }
  }, [embeddedQt33, qt33MappedUser, state, currentUserId]);

  const offlineDefaultUser = state?.users.find((user) => user.active && user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase())
    || state?.users.find((user) => user.active)
    || null;

  const resolveCurrentUser = () => {
    if (embeddedQt33 && qt33MappedUser) {
      return state?.users.find((u) => u.id === qt33MappedUser.id) || qt33MappedUser;
    }
    return state?.users.find((user) => user.id === currentUserId) || (SINGLE_USER_OFFLINE_MODE && !loggedOut ? offlineDefaultUser : null);
  };
  const currentUser = resolveCurrentUser();

  useEffect(() => {
    if (embeddedQt33) return;
    if (SINGLE_USER_OFFLINE_MODE && !loggedOut && offlineDefaultUser?.id && currentUserId !== offlineDefaultUser.id) {
      setCurrentUserId(offlineDefaultUser.id);
      return;
    }
    if (currentUserId) localStorage.setItem('qt33_attendance_current_user', currentUserId);
    else localStorage.removeItem('qt33_attendance_current_user');
  }, [currentUserId, loggedOut, offlineDefaultUser?.id, embeddedQt33]);
  useEffect(() => {
    if (embeddedQt33) return;
    if (loggedOut) localStorage.setItem('qt33_attendance_logged_out', '1');
    else localStorage.removeItem('qt33_attendance_logged_out');
  }, [loggedOut, embeddedQt33]);
  useEffect(() => {
    if (view && allowedViews.has(view)) localStorage.setItem('qt33_attendance_current_view', view);
    else localStorage.removeItem('qt33_attendance_current_view');
  }, [view]);
  useEffect(() => {
    if (!state) return;
    if (typeof state.settings.themeColor === 'string') {
      document.documentElement.style.setProperty('--theme', state.settings.themeColor);
    }
  }, [state]);

  useEffect(() => {
    if (!state || !embeddedQt33 || !qt33UserContext?.ready || !isAttendanceSupabaseSyncEnabled()) {
      return undefined;
    }
    const substationId = String(qt33UserContext.substationId || scopeSubstationId || '').trim();
    if (!substationId) {
      return undefined;
    }
    const now = new Date();
    const range = buildAttendanceDateRange(now.getFullYear(), now.getMonth());
    const hydrationKey = `${substationId}:${range.dateFrom}:${range.dateTo}`;
    if (attendanceSyncHydratedKeyRef.current === hydrationKey) {
      return undefined;
    }
    attendanceSyncHydratedKeyRef.current = hydrationKey;
    let cancelled = false;
    const run = async () => {
      try {
        await syncAttendanceForSubstation(qt33UserContext, {
          substationId,
          ...range,
        });
        const localRecords = await listAttendanceLocalRecords({
          substationId,
          ...range,
        });
        if (!cancelled && localRecords.length > 0) {
          setState((prev) => {
            const result = applyAttendanceLocalRecordsToState(prev, localRecords, { substationId });
            return result.state;
          });
        }
      } catch (error) {
        if (!cancelled) {
          console.warn('[Attendance/sync] initial pull failed', error);
          attendanceSyncHydratedKeyRef.current = '';
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [state, embeddedQt33, qt33UserContext, scopeSubstationId]);

  const navigateTo = (nextView) => {
    setView((currentView) => {
      if (!nextView || nextView === currentView) return currentView;
      viewHistoryRef.current = [...viewHistoryRef.current, currentView].slice(-20);
      return nextView;
    });
    setSidebarOpen(false);
  };

  useEffect(() => {
    if (!isAndroidApp || !currentUser) return undefined;

    const removeBackListener = CapacitorApp.addListener('backButton', async ({ canGoBack }) => {
      if (sidebarOpen) {
        setSidebarOpen(false);
        return;
      }
      if (viewHistoryRef.current.length > 0) {
        const previousView = viewHistoryRef.current[viewHistoryRef.current.length - 1];
        viewHistoryRef.current = viewHistoryRef.current.slice(0, -1);
        setView(previousView);
        return;
      }
      if (canGoBack && window.history.length > 1) {
        window.history.back();
        return;
      }
      if (view !== defaultView) {
        setView(defaultView);
        return;
      }

      const now = Date.now();
      if (now - lastBackPressRef.current < 2000) {
        await CapacitorApp.exitApp();
        return;
      }
      lastBackPressRef.current = now;
      setBackHintVisible(true);
    });

    return () => {
      removeBackListener.then((listener) => listener.remove());
    };
  }, [currentUser, defaultView, isAndroidApp, sidebarOpen, view]);

  useEffect(() => {
    if (!backHintVisible) return undefined;
    const timer = window.setTimeout(() => setBackHintVisible(false), 1800);
    return () => window.clearTimeout(timer);
  }, [backHintVisible]);

  if (!state) return <Splash />;
  if (migration.migrationPending) {
    return (
      <div className="grid min-h-[60vh] place-items-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center shadow-lg dark:border-amber-800 dark:bg-amber-950/30">
          <h2 className="text-lg font-bold text-amber-900 dark:text-amber-200">Old local Attendance data found</h2>
          <p className="mt-2 text-sm text-amber-800 dark:text-amber-300">
            Old local Attendance data found. Migrate it to this substation?
          </p>
          <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
            If you skip, you start fresh. The old data will remain in storage until you clear it manually.
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <button className="rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white shadow hover:bg-amber-700" onClick={migration.acceptMigration}>
              Yes, migrate data
            </button>
            <button className="rounded-xl border border-amber-300 px-5 py-2.5 text-sm font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:text-amber-200 dark:hover:bg-amber-900/40" onClick={migration.dismissMigration}>
              Skip, start fresh
            </button>
          </div>
        </div>
      </div>
    );
  }
  if (providerError) {
    return (
      <div className="grid min-h-[60vh] place-items-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-red-200 bg-red-50 p-6 text-center dark:border-red-800 dark:bg-red-950/30">
          <p className="text-sm font-medium text-red-700 dark:text-red-300">{providerError}</p>
          <button className="mt-4 rounded-xl bg-red-600 px-5 py-2 text-sm font-semibold text-white hover:bg-red-700" onClick={() => setProviderError('')}>Dismiss</button>
        </div>
      </div>
    );
  }
  if (!embeddedQt33 && !currentUser) return <Login state={state} setState={setState} onLogin={(userId) => { setLoggedOut(false); setView(defaultView); setCurrentUserId(userId); }} />;
  if (!currentUser) return <Splash />;
  if (!embeddedQt33 && !SINGLE_USER_OFFLINE_MODE && currentUser.forcePasswordChange) return <ForcePassword state={state} setState={setState} currentUser={currentUser} onLogout={() => setCurrentUserId('')} />;

  const updateState = (updater, action, auditExtra = null) => {
    setState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (embeddedQt33 && qt33UserContext) {
        next._meta = {
          substation_id: qt33UserContext.substationId || '',
          created_by: qt33UserContext.userId || '',
          updated_at: new Date().toISOString(),
        };
      }
      next.auditLogs = [
        {
          id: makeId('audit'),
          userId: currentUser.id,
          user: currentUser.email,
          action,
          at: new Date().toISOString(),
          ...(auditExtra && typeof auditExtra === 'object' ? auditExtra : {}),
        },
        ...(next.auditLogs || []),
      ].slice(0, 100);
      return next;
    });
  };

  const handleLogout = async () => {
    const u = currentUser;
    setState((prev) => ({
      ...prev,
      auditLogs: [
        {
          id: makeId('audit'),
          userId: u?.id ?? null,
          user: u?.email ?? '',
          action: 'Logout',
          entityType: 'session',
          at: new Date().toISOString(),
        },
        ...(prev.auditLogs || []),
      ].slice(0, 100),
    }));
    setSidebarOpen(false);
    setView(defaultView);
    localStorage.removeItem('qt33_attendance_current_view');
    setLoggedOut(true);
    setCurrentUserId('');
  };

  const recordDeniedAction = (detail, meta = {}) => {
    setState((prev) => ({
      ...prev,
      auditLogs: [
        {
          id: makeId('audit'),
          userId: currentUser?.id ?? null,
          user: currentUser?.email ?? 'unknown',
          action: `DENIED: ${detail}`,
          entityType: meta.entityType || 'authorization',
          details: meta.details ?? detail,
          at: new Date().toISOString(),
        },
        ...(prev.auditLogs || []),
      ].slice(0, 100),
    }));
    alert(meta.userMessage ?? 'You do not have access to perform this action.');
  };

  const ATTENDANCE_EMBEDDED_MODE = true;

  const hiddenTabsInQt33 = embeddedQt33 ? ['users'] : [];

  const nav = [
    ['dashboard', 'Dashboard', BarChart3],
    ['overtime', 'Overtime', Clock],
    ['attendance', 'Attendance', ClipboardCheck],
    ['employees', 'Employees', Users],
    ['masters', 'Office Master', Building2],
    ['users', 'Users & Access', UserCog],
    ['approvals', 'Approvals', CheckCircle2],
    ['settings', 'Settings', Settings],
  ].filter(
    ([id]) =>
      !hiddenTabsInQt33.includes(id) &&
      (isMainAdmin(currentUser) || !['users', 'approvals'].includes(id)),
  );
  const nativeDrawerOpen = !ATTENDANCE_EMBEDDED_MODE && isNativeApp && sidebarOpen;
  const currentViewLabel = view === 'home' ? 'Home' : nav.find(([id]) => id === view)?.[1] || 'Home';

  const commonProps = {
    state,
    setState: updateState,
    currentUser,
    recordDeniedAction,
    attendanceUserCtx: embeddedQt33 ? qt33UserContext : null,
  };

  if (ATTENDANCE_EMBEDDED_MODE) {
    return (
      <div className="att-embedded">
        <div className="att-embedded-header">
          <div className="att-embedded-header-info">
            <div className="att-embedded-header-icon">
              <CalendarDays size={20} />
            </div>
            <div>
              <h1 className="att-embedded-title">Attendance & Shift Chart</h1>
              <p className="att-embedded-subtitle">Staff attendance, shift chart, and overtime management</p>
            </div>
          </div>
          <div className="att-embedded-header-actions">
            <span className="att-embedded-user-badge">{currentUser.name}</span>
            {embeddedQt33 && onAdminChangeSubstation && (
              <button
                className="att-embedded-logout-btn"
                onClick={onAdminChangeSubstation}
                title="Switch substation"
              >
                <Building2 size={14} />
              </button>
            )}
            {!embeddedQt33 && (
              <button className="att-embedded-logout-btn" onClick={handleLogout} title="Logout from Attendance">
                <LogOut size={14} />
              </button>
            )}
          </div>
        </div>
        <nav className="att-embedded-tabs">
          {nav.map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => navigateTo(id)}
              className={`att-tab ${view === id ? 'att-tab--active' : ''}`}
            >
              <Icon size={15} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <section className="att-embedded-content">
          {view === 'home' && <HomeScreen currentUser={currentUser} setView={navigateTo} />}
          {view === 'dashboard' && <Dashboard {...commonProps} setView={navigateTo} />}
          {view === 'overtime' && <Overtime {...commonProps} />}
          {view === 'attendance' && <Attendance {...commonProps} />}
          {view === 'employees' && <Employees {...commonProps} />}
          {view === 'masters' && <Masters {...commonProps} />}
          {view === 'users' && <UsersAccess {...commonProps} />}
          {view === 'approvals' && <Approvals {...commonProps} />}
          {view === 'settings' && <SettingsView {...commonProps} />}
        </section>
      </div>
    );
  }

  return (
    <div className={`min-h-screen bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100 ${isNativeApp ? 'mobile-app' : ''}`}>
      {nativeDrawerOpen && <div className="fixed inset-0 z-30 bg-black/30 backdrop-blur-sm" onClick={() => setSidebarOpen(false)} />}
      {!isNativeApp && (
        <aside className={`fixed inset-y-0 z-40 w-72 border-r border-slate-200/80 bg-white px-5 py-6 shadow-xl shadow-slate-200/50 transition-all duration-300 dark:border-slate-800 dark:bg-slate-900 dark:shadow-none lg:left-0 ${sidebarOpen ? 'left-0' : '-left-80'}`}>
        <div className="flex items-center gap-3 px-1">
          <div className="grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-[var(--theme)] to-indigo-600 text-white shadow-md shadow-blue-500/20">
            <CalendarDays size={22} />
          </div>
          <div>
            <h1 className="text-sm font-bold leading-tight text-slate-900 dark:text-white">Attendance & Shift</h1>
            <p className="text-xs text-slate-400">Management System</p>
          </div>
          <button className="ml-auto rounded-lg p-2 text-slate-400 hover:bg-slate-100 lg:hidden dark:hover:bg-slate-800" onClick={() => setSidebarOpen(false)}><X size={18} /></button>
        </div>
        <nav className="mt-8 space-y-1">
          {nav.map(([id, label, Icon]) => (
            <button key={id} onClick={() => navigateTo(id)} className={`flex w-full items-center gap-3 rounded-xl px-4 py-2.5 text-left text-sm font-medium transition-all duration-150 ${view === id ? 'bg-[var(--theme)] text-white shadow-md shadow-blue-500/20' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}>
              <Icon size={18} /> {label}
            </button>
          ))}
        </nav>
        <div className="absolute bottom-6 left-5 right-5 rounded-2xl border border-slate-100 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/50">
          <div className="flex items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-lg bg-[var(--theme)]/10 text-[var(--theme)]">
              <Users size={16} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">{currentUser.name}</div>
              <div className="truncate text-xs text-slate-500">{currentUser.role}</div>
            </div>
          </div>
          <button
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 transition hover:bg-red-50 dark:border-red-900/50 dark:hover:bg-red-950/20"
            onClick={handleLogout}
          >
            <LogOut size={14} /> Logout
          </button>
        </div>
        </aside>
      )}
      {isNativeApp && (
        <aside className={`mobile-safe-top fixed inset-y-0 left-0 z-40 w-72 border-r border-slate-200/80 bg-white px-5 py-6 shadow-xl transition-transform duration-300 dark:border-slate-800 dark:bg-slate-900 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
          <div className="flex items-center gap-3 px-1">
            <div className="grid h-11 w-11 place-items-center rounded-2xl bg-gradient-to-br from-[var(--theme)] to-indigo-600 text-white shadow-md shadow-blue-500/20">
              <CalendarDays size={22} />
            </div>
            <div>
              <h1 className="text-sm font-bold leading-tight">Attendance & Shift</h1>
              <p className="text-xs text-slate-400">Account Drawer</p>
            </div>
            <button className="ml-auto rounded-lg p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => setSidebarOpen(false)}><X size={18} /></button>
          </div>
          <div className="mt-8 rounded-2xl border border-slate-100 bg-gradient-to-br from-slate-50 to-white p-5 dark:border-slate-800 dark:from-slate-800/50 dark:to-slate-900">
            <div className="text-xs font-semibold uppercase tracking-widest text-slate-400">Logged In</div>
            <div className="mt-3 text-base font-bold text-slate-900 dark:text-white">{currentUser.name}</div>
            <div className="mt-1 text-sm text-slate-500">{currentUser.role}</div>
            <div className="mt-1 truncate text-xs text-slate-400">{currentUser.email}</div>
          </div>
          <div className="mt-6">
            <button className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 py-3 text-sm font-semibold text-red-600 transition hover:bg-red-50 dark:border-red-900/50 dark:hover:bg-red-950/20" onClick={handleLogout}>
              <LogOut size={16} /> Logout
            </button>
          </div>
        </aside>
      )}
      <main className={isNativeApp ? '' : 'lg:pl-72'}>
        <header className="app-header sticky top-0 z-30 flex items-center gap-4 border-b border-slate-200/80 bg-white/80 px-5 py-3 backdrop-blur-xl dark:border-slate-800 dark:bg-slate-900/80">
          {!isNativeApp && <button className="rounded-xl p-2.5 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800" onClick={() => setSidebarOpen(true)}><Menu size={20} /></button>}
          {isNativeApp && (
            <button
              type="button"
              className="menu-button flex min-w-[170px] items-center gap-3 rounded-2xl p-2 text-left"
              onClick={() => setSidebarOpen(true)}
            >
              <span className="grid h-12 w-12 place-items-center rounded-xl border border-slate-200 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
                <Menu />
              </span>
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-[var(--theme)] to-indigo-600 text-white shadow-md shadow-blue-500/20">
                <CalendarDays size={20} />
              </span>
            </button>
          )}
          <div className="flex-1">
            <div className="text-[11px] font-semibold uppercase tracking-widest text-slate-400">Attendance & Shift Chart</div>
            <div className="text-base font-bold text-slate-900 dark:text-white">{currentViewLabel}</div>
          </div>
          <button className="rounded-xl p-2.5 text-slate-500 transition hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800" onClick={() => updateState((prev) => ({ ...prev, settings: { ...prev.settings, darkMode: !prev.settings.darkMode } }), 'Changed dark mode')}>
            {state.settings.darkMode ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </header>
        <section className="p-5 md:p-7">
          {view === 'home' && <HomeScreen currentUser={currentUser} setView={navigateTo} />}
          {view === 'dashboard' && <Dashboard {...commonProps} setView={navigateTo} />}
          {view === 'overtime' && <Overtime {...commonProps} />}
          {view === 'attendance' && <Attendance {...commonProps} />}
          {view === 'employees' && <Employees {...commonProps} />}
          {view === 'masters' && <Masters {...commonProps} />}
          {view === 'users' && <UsersAccess {...commonProps} />}
          {view === 'approvals' && <Approvals {...commonProps} />}
          {view === 'settings' && <SettingsView {...commonProps} />}
        </section>
      </main>
      {backHintVisible && (
        <div className="pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-2xl bg-slate-900/95 px-5 py-3 text-sm font-medium text-white shadow-xl backdrop-blur-sm">
          Press back again to exit
        </div>
      )}
    </div>
  );
}

function Splash() {
  return (
    <div className="grid min-h-screen place-items-center bg-gradient-to-br from-slate-900 via-slate-950 to-black text-white">
      <div className="text-center animate-fade-in">
        <div className="mx-auto mb-6 grid h-20 w-20 place-items-center rounded-3xl bg-[var(--theme)] shadow-lg shadow-blue-500/30">
          <CalendarDays size={38} />
        </div>
        <div className="text-xl font-bold tracking-tight">Attendance & Shift Chart</div>
        <div className="mt-2 text-sm text-slate-400">Loading system...</div>
        <div className="mt-6 mx-auto h-1 w-32 overflow-hidden rounded-full bg-slate-800">
          <div className="h-full w-1/2 animate-pulse rounded-full bg-[var(--theme)]" />
        </div>
      </div>
    </div>
  );
}

function Login({ state, setState, onLogin }) {
  const [email, setEmail] = useState(ADMIN_EMAIL);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const submit = async (event) => {
    event.preventDefault();
    const user = state.users.find((entry) => entry.email.toLowerCase() === email.toLowerCase() && entry.active);
    if (!user || user.passwordHash !== (await sha256(password))) {
      setError('Invalid email or password.');
      return;
    }
    setState((prev) => ({
      ...prev,
      auditLogs: [
        {
          id: makeId('audit'),
          userId: user.id,
          user: user.email,
          action: 'Login',
          entityType: 'session',
          at: new Date().toISOString(),
        },
        ...(prev.auditLogs || []),
      ].slice(0, 100),
    }));
    onLogin(user.id);
  };
  return (
    <div className="grid min-h-screen bg-gradient-to-br from-slate-50 via-blue-50/30 to-slate-100 p-4 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 lg:grid-cols-[1.1fr_0.9fr]">
      <div className="hidden items-center justify-center rounded-3xl bg-gradient-to-br from-[var(--theme)] via-blue-600 to-indigo-700 p-12 text-white shadow-2xl shadow-blue-500/20 lg:flex">
        <div className="max-w-xl animate-fade-in">
          <div className="mb-8 inline-flex rounded-2xl bg-white/15 p-5 backdrop-blur-sm">
            <Shield size={48} />
          </div>
          <h1 className="text-4xl font-bold leading-tight tracking-tight">Office Attendance & Shift Chart Management System</h1>
          <p className="mt-5 text-lg leading-relaxed text-white/80">Monthly attendance, shift rotation, approval workflow, PDF reports, and Android APK support in one professional workspace.</p>
          <div className="mt-10 flex items-center gap-4">
            <div className="flex -space-x-2">
              {['#dcfce7', '#dbeafe', '#fef3c7', '#fae8ff'].map((c, i) => (
                <div key={i} className="h-10 w-10 rounded-full border-2 border-white/40" style={{ background: c }} />
              ))}
            </div>
            <span className="text-sm text-white/70">Trusted by offices across Maharashtra</span>
          </div>
        </div>
      </div>
      <div className="flex items-center justify-center">
        <form onSubmit={submit} className="w-full max-w-md animate-scale-in rounded-2xl border border-slate-200/80 bg-white/80 p-8 shadow-xl backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/80">
          <div className="mb-8">
            <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-[var(--theme)] to-indigo-600 text-white shadow-lg shadow-blue-500/20">
              <Lock size={24} />
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Welcome back</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Sign in with your office credentials</p>
          </div>
          {error && <div className="mb-5 rounded-xl bg-red-50 p-4 text-sm font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</div>}
          <div className="space-y-5">
            <div>
              <label className="field-label">Email address</label>
              <input className="input" value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="Enter your email" required />
            </div>
            <div>
              <label className="field-label">Password</label>
              <input className="input" value={password} onChange={(e) => setPassword(e.target.value)} type="password" placeholder="Enter your password" required />
            </div>
          </div>
          <button className="btn-primary mt-7 w-full py-3 text-base" type="submit">Sign In</button>
          <p className="mt-5 text-center text-xs text-slate-400 dark:text-slate-500">Default admin is seeded for first setup. Password must be changed on first login.</p>
        </form>
      </div>
    </div>
  );
}

function ForcePassword({ state, setState, currentUser, onLogout }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const submit = async (event) => {
    event.preventDefault();
    if (password.length < 8 || password !== confirm) {
      setError('Enter matching passwords with at least 8 characters.');
      return;
    }
    const passwordHash = await sha256(password);
    if (passwordHash === await sha256(DEFAULT_ADMIN_PASSWORD)) {
      setError('Choose a new password different from the first-login password.');
      return;
    }
    setState({ ...state, users: state.users.map((user) => user.id === currentUser.id ? { ...user, passwordHash, forcePasswordChange: false } : user) });
  };
  return (
    <div className="grid min-h-screen place-items-center bg-gradient-to-br from-slate-50 to-blue-50/30 p-4 dark:from-slate-950 dark:to-slate-900">
      <form onSubmit={submit} className="w-full max-w-md animate-scale-in rounded-2xl border border-slate-200/80 bg-white/80 p-8 shadow-xl backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/80">
        <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-lg shadow-amber-500/20">
          <Lock size={24} />
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Change Password</h1>
        <p className="mt-2 text-sm text-slate-500">Main Admin must set a private password before using the application.</p>
        {error && <div className="mt-5 rounded-xl bg-red-50 p-4 text-sm font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</div>}
        <div className="mt-6 space-y-4">
          <div>
            <label className="field-label">New Password</label>
            <input className="input" type="password" placeholder="Minimum 8 characters" value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <div>
            <label className="field-label">Confirm Password</label>
            <input className="input" type="password" placeholder="Re-enter your password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </div>
        </div>
        <button className="btn-primary mt-7 w-full py-3">Save New Password</button>
        <button type="button" className="mt-3 w-full rounded-xl py-2.5 text-sm font-medium text-slate-500 transition hover:bg-slate-100 dark:hover:bg-slate-800" onClick={onLogout}>Logout</button>
      </form>
    </div>
  );
}

function Overtime({ state, setState, currentUser, recordDeniedAction }) {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [substationId, setSubstationId] = useState(state.substations[0]?.id || '');
  const [employeeId, setEmployeeId] = useState('');
  const [draft, setDraft] = useState(null);
  const [pendingSuggestions, setPendingSuggestions] = useState([]);
  const [newRow, setNewRow] = useState({
    date: '',
    fromTime: '09:00',
    toTime: '17:00',
    reason: '',
    category: 'General',
  });

  const accessibleSubs = useMemo(
    () => filteredMastersForUser(state, currentUser).substations,
    [state.offices, state.divisions, state.subdivisions, state.sections, state.substations, state.employees, currentUser],
  );

  useEffect(() => {
    if (substationId && !accessibleSubs.some((s) => s.id === substationId)) setSubstationId(accessibleSubs[0]?.id || '');
  }, [accessibleSubs, substationId]);

  const employeesForSub = useMemo(
    () =>
      state.employees.filter((e) => e.status === 'Active' && e.substationId === substationId && canAccessEmployee(e, currentUser)),
    [state.employees, substationId, currentUser],
  );

  useEffect(() => {
    if (employeeId && !employeesForSub.some((e) => e.id === employeeId)) setEmployeeId('');
  }, [employeesForSub, employeeId]);

  const selectedEmployee = state.employees.find((e) => e.id === employeeId);

  useEffect(() => {
    if (!employeeId || !substationId) {
      setDraft(null);
      setPendingSuggestions([]);
      return;
    }
    const saved = state.overtimeStatements.find(
      (s) => s.year === year && s.month === month && s.substationId === substationId && s.employeeId === employeeId,
    );
    const emp = state.employees.find((e) => e.id === employeeId);
    if (!emp || !canAccessEmployee(emp, currentUser)) {
      setDraft(null);
      setPendingSuggestions([]);
      return;
    }
    if (saved && !canAccessOvertimeStatement(saved, currentUser)) {
      setDraft(null);
      setPendingSuggestions([]);
      return;
    }
    if (saved) setDraft(JSON.parse(JSON.stringify(saved)));
    else {
      setDraft({
        id: makeId('ot'),
        year,
        month,
        substationId,
        employeeId,
        officeId: emp.officeId,
        divisionId: emp.divisionId,
        subdivisionId: emp.subdivisionId,
        sectionId: emp.sectionId,
        rows: [],
        statementReason: '',
        remarks: '',
        createdByUserId: currentUser.id,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
    setPendingSuggestions([]);
  }, [year, month, substationId, employeeId, state.overtimeStatements, currentUser]);

  const patchRow = (rowId, patch) => {
    setDraft((d) => {
      if (!d) return d;
      return {
        ...d,
        rows: d.rows.map((r) => {
          if (r.id !== rowId) return r;
          const next = { ...r, ...patch };
          if (patch.fromTime !== undefined || patch.toTime !== undefined) {
            next.totalHours = hoursBetweenDecimal(next.fromTime, next.toTime);
          }
          return next;
        }),
      };
    });
  };

  const addManualRow = () => {
    if (!draft) return;
    const fromT = newRow.fromTime;
    const toT = newRow.toTime;
    const th = hoursBetweenDecimal(fromT, toT);
    if (th <= 0) return alert('From time must be before To time (overnight: end time after midnight).');
    if (!newRow.date) return alert('Select overtime date.');
    if (!newRow.reason.trim()) return alert('Reason is required for each entry.');
    if (draft.rows.some((r) => r.date === newRow.date)) {
      if (!window.confirm('An entry already exists for this date. Add another row anyway?')) return;
    }
    setDraft({
      ...draft,
      rows: [
        ...draft.rows,
        {
          id: makeId('otr'),
          date: newRow.date,
          fromTime: fromT,
          toTime: toT,
          totalHours: th,
          reason: newRow.reason.trim(),
          category: newRow.category || 'General',
          source: 'manual',
        },
      ],
    });
    setNewRow({ ...newRow, date: '', reason: '' });
  };

  const removeRow = (rowId) => {
    if (!window.confirm('Remove this overtime row?')) return;
    setDraft((d) => (d ? { ...d, rows: d.rows.filter((r) => r.id !== rowId) } : d));
  };

  const runSuggestions = () => {
    if (!draft || !employeeId) return;
    const existingDates = new Set(draft.rows.map((r) => r.date));
    const sug = buildOvertimeSuggestions(state, currentUser, employeeId, substationId, year, month, existingDates);
    const filtered = sug.filter((s) => !draft.rows.some((r) => r.date === s.date));
    setPendingSuggestions(filtered);
    if (filtered.length === 0) {
      alert(
        'No new suggestions. Generate attendance for this month/substation including this employee, or entries may already exist.',
      );
    }
  };

  const acceptSuggestion = (sug) => {
    if (!draft) return;
    if (draft.rows.some((r) => r.date === sug.date) && !window.confirm('This date already has a row. Add suggested row anyway?')) return;
    setDraft({
      ...draft,
      rows: [...draft.rows, { ...sug, id: makeId('otr'), source: 'auto' }],
    });
    setPendingSuggestions((p) => p.filter((x) => x.id !== sug.id));
  };

  const acceptAllSuggestions = () => {
    if (!draft || pendingSuggestions.length === 0) return;
    const nextRows = [...draft.rows];
    const consumed = [];
    for (const sug of pendingSuggestions) {
      if (nextRows.some((r) => r.date === sug.date)) continue;
      nextRows.push({ ...sug, id: makeId('otr'), source: 'auto' });
      consumed.push(sug.id);
    }
    setDraft({ ...draft, rows: nextRows });
    setPendingSuggestions((p) => p.filter((x) => !consumed.includes(x.id)));
  };

  const dismissSuggestion = (id) => setPendingSuggestions((p) => p.filter((x) => x.id !== id));

  const saveStatement = () => {
    if (!draft) return;
    const emp = state.employees.find((e) => e.id === draft.employeeId);
    if (!emp || !canAccessEmployee(emp, currentUser)) {
      recordDeniedAction('Overtime save denied (employee not in your scope)', { entityType: 'employee', entityId: draft.employeeId });
      return;
    }
    const existed = state.overtimeStatements.find((s) => s.id === draft.id);
    if (existed && !canAccessOvertimeStatement(existed, currentUser)) {
      recordDeniedAction('Overtime save denied', { entityType: 'overtime', entityId: draft.id });
      return;
    }
    const dup = findDuplicateOvertimeDates(draft.rows);
    if (dup.length) return alert(`Duplicate dates not allowed: ${dup.map(formatDisplayDate).join(', ')}`);
    for (const r of draft.rows) {
      if (!r.reason?.trim()) return alert(`Reason required for row on ${formatDisplayDate(r.date)}.`);
      const hrs = hoursBetweenDecimal(r.fromTime, r.toTime);
      if (hrs <= 0) return alert(`Invalid From/To times on ${formatDisplayDate(r.date)}.`);
    }
    setState(
      (prev) => {
        const others = prev.overtimeStatements.filter((s) => s.id !== draft.id);
        const ownerId = existed?.createdByUserId ?? draft.createdByUserId ?? currentUser.id;
        const toSave = { ...draft, createdByUserId: ownerId, updatedAt: new Date().toISOString() };
        return { ...prev, overtimeStatements: [...others, toSave] };
      },
      'Saved overtime statement',
      { entityType: 'overtime', entityId: draft.id },
    );
  };

  const deleteStatement = () => {
    if (!draft) return;
    const exists = state.overtimeStatements.find((s) => s.id === draft.id);
    if (!exists) return alert('Nothing saved yet for this selection.');
    if (!canAccessOvertimeStatement(exists, currentUser)) return recordDeniedAction('Overtime delete denied', { entityType: 'overtime', entityId: draft.id });
    if (!window.confirm('Delete saved overtime statement for this employee & month?')) return;
    setState((prev) => ({ ...prev, overtimeStatements: prev.overtimeStatements.filter((s) => s.id !== draft.id) }), 'Deleted overtime statement', {
      entityType: 'overtime',
      entityId: draft.id,
    });
  };

  const printId = draft ? `print-overtime-${draft.id}` : 'print-overtime';

  if (accessibleSubs.length === 0) {
    return (
      <Panel title="Overtime">
        <Empty text="No substation access. Contact Main Admin." />
      </Panel>
    );
  }

  return (
    <div className="overtime-app-print space-y-5">
      <Panel title="Overtime — filters">
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
          <Select label="Month" value={month} onChange={(v) => setMonth(Number(v))} options={monthNames.map((m, i) => [i, m])} />
          <Input label="Year" type="number" value={year} onChange={(v) => setYear(Number(v))} />
          <Select
            label="Substation"
            value={substationId}
            onChange={(v) => setSubstationId(v)}
            options={accessibleSubs.map((s) => [s.id, s.name])}
          />
          <Select
            label="Employee"
            value={employeeId}
            onChange={(v) => setEmployeeId(v)}
            options={[['', '— Select —'], ...employeesForSub.map((e) => [e.id, `${e.name} (${e.cpf})`])]}
          />
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Hours only — no amount or rate. Suggestions are not saved until you add them and click Save statement.
        </p>
      </Panel>

      {draft && selectedEmployee && (
        <>
          <Panel title="Manual entry & rows">
            <div className="mb-4 grid gap-3 rounded border border-slate-200 p-3 dark:border-slate-700 md:grid-cols-6">
              <label className="block md:col-span-2">
                <span className="field-label">Date of overtime</span>
                <input
                  className="input"
                  type="date"
                  value={newRow.date}
                  onChange={(e) => setNewRow({ ...newRow, date: e.target.value })}
                />
              </label>
              <label className="block">
                <span className="field-label">From</span>
                <input
                  className="input"
                  type="time"
                  value={newRow.fromTime}
                  onChange={(e) => setNewRow({ ...newRow, fromTime: e.target.value })}
                />
              </label>
              <label className="block">
                <span className="field-label">To</span>
                <input
                  className="input"
                  type="time"
                  value={newRow.toTime}
                  onChange={(e) => setNewRow({ ...newRow, toTime: e.target.value })}
                />
              </label>
              <Select
                label="Type / category"
                value={newRow.category}
                onChange={(v) => setNewRow({ ...newRow, category: v })}
                options={overtimeCategoryOptions.map((c) => [c, c])}
              />
              <Input label="Reason" value={newRow.reason} onChange={(v) => setNewRow({ ...newRow, reason: v })} />
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary" onClick={addManualRow}>
                Add row
              </button>
              <button type="button" className="btn-secondary" onClick={runSuggestions}>
                Suggest from attendance
              </button>
              <span className="self-center text-sm text-slate-500">
                Monthly total: <b>{formatHoursDisplay(sumOvertimeHours(draft.rows))}</b>
              </span>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Sr</th>
                    <th>Date</th>
                    <th>From</th>
                    <th>To</th>
                    <th>Total Hrs.</th>
                    <th>Category</th>
                    <th>Reason</th>
                    <th>Source</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {draft.rows.length === 0 && (
                    <tr>
                      <td colSpan={9} className="text-center text-slate-500">
                        No rows yet.
                      </td>
                    </tr>
                  )}
                  {draft.rows.map((r, idx) => (
                    <tr key={r.id}>
                      <td>{idx + 1}</td>
                      <td>
                        <input
                          type="date"
                          className="input py-1 text-xs"
                          value={r.date}
                          onChange={(e) => patchRow(r.id, { date: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          type="time"
                          className="input py-1 text-xs"
                          value={r.fromTime}
                          onChange={(e) => patchRow(r.id, { fromTime: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          type="time"
                          className="input py-1 text-xs"
                          value={r.toTime}
                          onChange={(e) => patchRow(r.id, { toTime: e.target.value })}
                        />
                      </td>
                      <td>{formatHoursDisplay(r.totalHours)}</td>
                      <td>
                        <select
                          className="input py-1 text-xs"
                          value={r.category || 'General'}
                          onChange={(e) => patchRow(r.id, { category: e.target.value })}
                        >
                          {overtimeCategoryOptions.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input className="input py-1 text-xs" value={r.reason} onChange={(e) => patchRow(r.id, { reason: e.target.value })} />
                      </td>
                      <td className="text-xs">{r.source === 'auto' ? 'Auto' : 'Manual'}</td>
                      <td>
                        <button type="button" className="link text-red-600" onClick={() => removeRow(r.id)}>
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <label className="mt-4 block">
              <span className="field-label">Reason paragraph (PDF)</span>
              <textarea
                className="input min-h-20"
                placeholder="Optional combined reason text for the PDF. If empty, row reasons are concatenated."
                value={draft.statementReason}
                onChange={(e) => setDraft({ ...draft, statementReason: e.target.value })}
              />
            </label>
            <label className="mt-3 block">
              <span className="field-label">Remarks (optional)</span>
              <input className="input" value={draft.remarks} onChange={(e) => setDraft({ ...draft, remarks: e.target.value })} />
            </label>

            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className="btn-primary" onClick={saveStatement}>
                Save statement
              </button>
              <button type="button" className="btn-secondary" onClick={() => exportOvertimePdf(draft, state, printId, currentUser)}>
                <FileText size={17} /> Download PDF
              </button>
              <button type="button" className="btn-secondary" onClick={() => exportOvertimeExcel(draft, state, selectedEmployee, currentUser)}>
                <FileSpreadsheet size={17} /> Excel
              </button>
              <button type="button" className="btn-secondary" onClick={() => window.print()}>
                <Printer size={17} /> Print (browser)
              </button>
              {state.overtimeStatements.some((s) => s.id === draft.id) && (
                <button type="button" className="btn-secondary border-red-200 text-red-700" onClick={deleteStatement}>
                  <Trash2 size={17} /> Delete saved
                </button>
              )}
            </div>
          </Panel>

          {pendingSuggestions.length > 0 && (
            <Panel title="Suggested overtime (review — not saved until added)">
              <div className="mb-3 flex flex-wrap gap-2">
                <button type="button" className="btn-secondary" onClick={acceptAllSuggestions}>
                  Accept all non-conflicting
                </button>
              </div>
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>From–To</th>
                    <th>Hrs</th>
                    <th>Category</th>
                    <th>Reason</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {pendingSuggestions.map((s) => (
                    <tr key={s.id}>
                      <td>{formatDisplayDate(s.date)}</td>
                      <td>
                        {s.fromTime} – {s.toTime}
                      </td>
                      <td>{formatHoursDisplay(s.totalHours)}</td>
                      <td>{s.category}</td>
                      <td className="max-w-xs text-xs">{s.reason}</td>
                      <td>
                        <button type="button" className="link" onClick={() => acceptSuggestion(s)}>
                          Accept
                        </button>{' '}
                        <button type="button" className="link text-slate-500" onClick={() => dismissSuggestion(s.id)}>
                          Dismiss
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          )}

          <div className="print-root-mount">
            <Panel title="PDF preview (A4 portrait)">
              <div className="overflow-auto rounded border border-dashed border-slate-200 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-900/40">
                <OvertimePrintTemplate id={printId} statement={draft} employee={selectedEmployee} state={state} />
              </div>
            </Panel>
          </div>
        </>
      )}

      {employeeId && !selectedEmployee && <Empty text="Employee not found or no access." />}
    </div>
  );
}

function getHomeItems(currentUser) {
  const homeItems = [
    ['Dashboard', 'dashboard', BarChart3, 'from-blue-600 to-cyan-500'],
    ['Attendance', 'attendance', ClipboardCheck, 'from-blue-600 to-indigo-500'],
    ['Shift Chart', 'attendance', CalendarDays, 'from-emerald-600 to-teal-500'],
    ['Overtime', 'overtime', Clock, 'from-amber-500 to-orange-500'],
    ['Employees', 'employees', Users, 'from-violet-600 to-fuchsia-500'],
    ['Office Master', 'masters', Building2, 'from-slate-700 to-slate-500'],
    ['User & Access', 'users', UserCog, 'from-rose-600 to-pink-500'],
    ['Approvals', 'approvals', CheckCircle2, 'from-green-600 to-emerald-500'],
    ['Settings', 'settings', Settings, 'from-sky-600 to-blue-500'],
  ].filter(([, target]) => isMainAdmin(currentUser) || !['users', 'approvals'].includes(target));
  return homeItems;
}

function HomeScreen({ currentUser, setView }) {
  const homeItems = getHomeItems(currentUser);
  return (
    <section className="animate-fade-in rounded-3xl border border-slate-100 bg-gradient-to-br from-white via-slate-50/50 to-blue-50/30 p-6 shadow-sm dark:border-slate-800 dark:from-slate-900 dark:via-slate-900 dark:to-slate-950">
      <div className="flex items-center gap-4">
        <div className="grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-[var(--theme)] to-indigo-600 text-white shadow-lg shadow-blue-500/25">
          <CalendarDays size={26} />
        </div>
        <div>
          <div className="text-base font-bold text-slate-900 dark:text-white">Attendance & Shift Chart</div>
          <div className="text-xs font-medium uppercase tracking-widest text-slate-400">Quick Access</div>
        </div>
      </div>
      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
        {homeItems.map(([label, target, Icon, accent]) => (
          <button
            key={label}
            type="button"
            onClick={() => setView(target)}
            className="group rounded-2xl border border-slate-100 bg-white p-5 text-left shadow-sm transition-all duration-200 hover:-translate-y-1 hover:shadow-lg dark:border-slate-800 dark:bg-slate-900"
          >
            <div className={`inline-flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br ${accent} text-white shadow-md transition-transform group-hover:scale-110`}>
              <Icon size={22} />
            </div>
            <div className="mt-4 text-sm font-bold text-slate-900 dark:text-white">{label}</div>
            <div className="mt-1 text-xs text-slate-400">Open {label}</div>
          </button>
        ))}
      </div>
    </section>
  );
}

function Dashboard({ state, currentUser, setView }) {
  const masters = filteredMastersForUser(state, currentUser);
  const scopedEmployees = state.employees.filter((emp) => canAccessEmployee(emp, currentUser));
  const accessibleAttendance = state.attendanceMonths.filter((m) => canAccessAttendanceRecord(m, currentUser));
  const pending = accessibleAttendance.filter((month) => month.status === 'Submitted').length;
  const cards = [
    ['Total Employees', scopedEmployees.length, Users],
    ['Total Operators', scopedEmployees.filter((e) => e.employeeType === 'Operator').length, CalendarDays],
    ['Technician & Engg', scopedEmployees.filter((e) => e.employeeType === 'Technician & Engineering').length, Shield],
    ['Apprentice', scopedEmployees.filter((e) => e.employeeType === 'Apprentice').length, ClipboardCheck],
    ['Outsourcing', scopedEmployees.filter((e) => e.employeeType === 'Outsourcing').length, Building2],
    ['Offices', masters.offices.length, Building2],
    ['Substations', masters.substations.length, Smartphone],
    ['Pending Approval', pending, CheckCircle2],
  ];
  return (
    <div className="animate-fade-in space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(([label, value, Icon]) => <MetricCard key={label} label={label} value={value} Icon={Icon} />)}
      </div>
      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        <Panel title="Recent Attendance">
          <div className="overflow-x-auto rounded-xl border border-slate-100 dark:border-slate-800">
            <table className="table">
              <thead><tr><th>Month</th><th>Office</th><th>Type</th><th>Status</th><th>Updated</th></tr></thead>
              <tbody>
                {accessibleAttendance.slice(0, 8).map((month) => (
                  <tr key={month.id}><td className="font-medium">{monthNames[month.month]} {month.year}</td><td>{getName(state.offices, month.officeId)}</td><td>{month.employeeType}</td><td><StatusPill status={month.status} /></td><td className="text-xs text-slate-500">{new Date(month.updatedAt).toLocaleString()}</td></tr>
                ))}
                {accessibleAttendance.length === 0 && <tr><td colSpan="5" className="text-center text-slate-400 py-8">No attendance in your scope yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Quick Actions">
          <div className="grid gap-2.5">
            {[
              ['Add Employee', 'employees', Users],
              ['Overtime', 'overtime', Clock],
              ['Create Attendance', 'attendance', ClipboardCheck],
              ['Generate Shift Chart', 'attendance', CalendarDays],
              ['Export PDF', 'attendance', FileText],
              ['Add User', 'users', UserCog],
              ['Settings', 'settings', Settings],
            ].filter(([label, target]) => isMainAdmin(currentUser) || target !== 'users')
            .map(([label, target, Icon]) => (
              <button className="flex w-full items-center gap-3 rounded-xl border border-slate-100 bg-white px-4 py-3 text-left text-sm font-medium text-slate-700 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-200" key={label} onClick={() => setView(target)}>
                <div className="grid h-9 w-9 place-items-center rounded-lg bg-[var(--theme)]/10">
                  <Icon size={17} className="text-[var(--theme)]" />
                </div>
                {label}
              </button>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}

function MetricCard({ label, value, Icon }) {
  return (
    <div className="group rounded-2xl border border-slate-100 bg-white p-5 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-start justify-between">
        <div>
          <span className="text-sm font-medium text-slate-500 dark:text-slate-400">{label}</span>
          <div className="mt-2 text-3xl font-bold text-slate-900 dark:text-white">{value}</div>
        </div>
        <div className="rounded-xl bg-[var(--theme)]/10 p-3 transition-transform group-hover:scale-110">
          <Icon className="text-[var(--theme)]" size={22} />
        </div>
      </div>
    </div>
  );
}

function Attendance({ state, setState, currentUser, recordDeniedAction, attendanceUserCtx }) {
  const now = new Date();
  const [filters, setFilters] = useState({
    month: now.getMonth(),
    year: now.getFullYear(),
    officeId: state.offices[0]?.id || '',
    divisionId: state.divisions[0]?.id || '',
    subdivisionId: state.subdivisions[0]?.id || '',
    sectionId: state.sections[0]?.id || '',
    substationId: state.substations[0]?.id || '',
    employeeType: 'Operator',
    shiftLogic: state.settings.defaultShiftLogic,
    generalShiftEmployeeId: '',
  });
  const [bulkSubstationScope, setBulkSubstationScope] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const masters = useMemo(
    () => filteredMastersForUser(state, currentUser),
    [state.offices, state.divisions, state.subdivisions, state.sections, state.substations, state.employees, currentUser],
  );
  useEffect(() => {
    setFilters((prev) => {
      const next = { ...prev };
      if (!masters.offices.some((o) => o.id === prev.officeId)) next.officeId = masters.offices[0]?.id || '';
      if (!masters.divisions.some((d) => d.id === prev.divisionId)) next.divisionId = masters.divisions[0]?.id || '';
      if (!masters.subdivisions.some((s) => s.id === prev.subdivisionId)) next.subdivisionId = masters.subdivisions[0]?.id || '';
      if (!masters.sections.some((s) => s.id === prev.sectionId)) next.sectionId = masters.sections[0]?.id || '';
      if (!masters.substations.some((s) => s.id === prev.substationId)) next.substationId = masters.substations[0]?.id || '';
      return next;
    });
  }, [masters]);
  const accessibleSubstations = masters.substations;
  const bulkScopeLabel = bulkSubstationScope ? getName(state.substations, bulkSubstationScope) : 'all accessible substations';
  useEffect(() => {
    if (bulkSubstationScope && !accessibleSubstations.some((s) => s.id === bulkSubstationScope)) setBulkSubstationScope('');
  }, [bulkSubstationScope, accessibleSubstations]);
  const records = state.attendanceMonths.filter((record) => canAccessAttendanceRecord(record, currentUser));
  const selectedRaw = selectedId ? state.attendanceMonths.find((item) => item.id === selectedId) : null;
  const monthRecord =
    selectedRaw && canAccessAttendanceRecord(selectedRaw, currentUser) ? selectedRaw : null;
  useEffect(() => {
    if (selectedId && !monthRecord) setSelectedId('');
  }, [selectedId, monthRecord]);
  const eligibleEmployees = state.employees.filter((emp) => {
    if (emp.employeeType !== filters.employeeType) return false;
    if (!canAccessEmployee(emp, currentUser)) return false;
    if (filters.substationId && emp.substationId !== filters.substationId) return false;
    // Special rule: include Inactive Operators in charts, but show '-' for attendance.
    if (filters.employeeType === 'Operator') return true;
    return emp.status === 'Active';
  });
  const eligibleEmployeesSorted = [...eligibleEmployees].sort((a, b) => Number(a?.srNo || 0) - Number(b?.srNo || 0));
  const eligibleOperatorsSorted = eligibleEmployeesSorted.filter((emp) => emp.employeeType === 'Operator');
  useEffect(() => {
    if (filters.employeeType !== 'Operator' && filters.generalShiftEmployeeId) {
      setFilters((prev) => ({ ...prev, generalShiftEmployeeId: '' }));
      return;
    }
    if (
      filters.employeeType === 'Operator' &&
      filters.generalShiftEmployeeId &&
      !eligibleOperatorsSorted.some((emp) => emp.id === filters.generalShiftEmployeeId)
    ) {
      setFilters((prev) => ({ ...prev, generalShiftEmployeeId: '' }));
    }
  }, [filters.employeeType, filters.generalShiftEmployeeId, eligibleOperatorsSorted]);

  const createAttendance = () => {
    const rows = eligibleEmployeesSorted.map((employee) => {
      const inactive = employee.status !== 'Active';
      const yearNum = Number(filters.year);
      const monthNum = Number(filters.month);
      const dc = daysInMonth(yearNum, monthNum);
      if (inactive) {
        const cells = {};
        for (let day = 1; day <= dc; day += 1) cells[day] = '-';
        return { employeeId: employee.id, cells };
      }
      return { employeeId: employee.id, cells: generateAttendanceCells(employee, yearNum, monthNum, state.settings.defaultAttendance) };
    });
    const operatorRows = eligibleOperatorsSorted;
    const record = {
      id: makeId('att'),
      ...filters,
      year: Number(filters.year),
      month: Number(filters.month),
      rows,
      shiftChart: filters.employeeType === 'Operator'
        ? generateShiftChart(operatorRows, Number(filters.year), Number(filters.month), filters.shiftLogic, filters.generalShiftEmployeeId)
        : {},
      manualShiftEdits: {},
      nightAllowanceOverrides: {},
      remark: defaultRemarkText,
      status: 'Draft',
      rejectionRemark: '',
      locked: false,
      createdByUserId: currentUser.id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setState((prev) => ({ ...prev, attendanceMonths: [record, ...prev.attendanceMonths] }), 'Created attendance month', {
      entityType: 'attendance',
      entityId: record.id,
    });
    setSelectedId(record.id);
  };

  const updateRecord = (record) => {
    if (!canAccessAttendanceRecord(record, currentUser)) {
      recordDeniedAction('Attendance save denied (not your record)', { entityType: 'attendance', entityId: record.id });
      return;
    }
    setState(
      (prev) => ({
        ...prev,
        attendanceMonths: prev.attendanceMonths.map((item) => (item.id === record.id ? { ...record, updatedAt: new Date().toISOString() } : item)),
      }),
      'Edited attendance month',
      { entityType: 'attendance', entityId: record.id },
    );
  };
  const deleteAttendance = (record) => {
    if (!canAccessAttendanceRecord(record, currentUser)) {
      recordDeniedAction('Attendance delete denied', { entityType: 'attendance', entityId: record.id });
      return;
    }
    const label = `${monthNames[record.month]} ${record.year} — ${record.employeeType} — ${getName(state.substations, record.substationId)}`;
    if (!window.confirm(`Delete this attendance record?\n\n${label}\n\nThis cannot be undone.`)) return;
    setState((prev) => ({ ...prev, attendanceMonths: prev.attendanceMonths.filter((item) => item.id !== record.id) }), 'Deleted attendance month', {
      entityType: 'attendance',
      entityId: record.id,
    });
    setSelectedId('');
  };
  const recordInBulkScope = (record) =>
    canAccessAttendanceRecord(record, currentUser) && (!bulkSubstationScope || record.substationId === bulkSubstationScope);

  const deleteAllDraftAttendances = () => {
    const targets = state.attendanceMonths.filter((r) => r.status === 'Draft' && recordInBulkScope(r));
    if (targets.length === 0) return alert('No draft attendance records in the selected scope.');
    if (
      !window.confirm(
        `Delete ${targets.length} draft attendance record(s) for ${bulkScopeLabel}?\n\nThis cannot be undone.`,
      )
    )
      return;
    setState(
      (prev) => ({
        ...prev,
        attendanceMonths: prev.attendanceMonths.filter((r) => !(r.status === 'Draft' && recordInBulkScope(r))),
      }),
      `Deleted draft attendance (${bulkScopeLabel})`,
    );
    setSelectedId('');
  };
  const deleteAllAttendances = () => {
    const targets = state.attendanceMonths.filter((r) => recordInBulkScope(r));
    if (targets.length === 0) return alert('No attendance records in the selected scope.');
    if (
      !window.confirm(
        `Delete ALL ${targets.length} attendance record(s) for ${bulkScopeLabel} (draft, submitted, approved, rejected)?\n\nThis cannot be undone.`,
      )
    )
      return;
    setState(
      (prev) => ({
        ...prev,
        attendanceMonths: prev.attendanceMonths.filter((r) => !recordInBulkScope(r)),
      }),
      `Deleted attendance months (${bulkScopeLabel})`,
    );
    setSelectedId('');
  };

  const selectedEmployees = monthRecord ? monthRecord.rows.map((row) => state.employees.find((emp) => emp.id === row.employeeId)).filter(Boolean) : [];

  return (
    <div className="space-y-5">
      <Panel title="Create Monthly Attendance">
        <div className="grid gap-3 md:grid-cols-4 xl:grid-cols-8">
          <Select label="Month" value={filters.month} onChange={(v) => setFilters({ ...filters, month: Number(v) })} options={monthNames.map((m, i) => [i, m])} />
          <Input label="Year" type="number" value={filters.year} onChange={(v) => setFilters({ ...filters, year: v })} />
          <Select label="Office" value={filters.officeId} onChange={(v) => setFilters({ ...filters, officeId: v })} options={masters.offices.map((o) => [o.id, o.name])} />
          <Select label="Division" value={filters.divisionId} onChange={(v) => setFilters({ ...filters, divisionId: v })} options={masters.divisions.map((o) => [o.id, o.name])} />
          <Select label="Sub-Division" value={filters.subdivisionId} onChange={(v) => setFilters({ ...filters, subdivisionId: v })} options={masters.subdivisions.map((o) => [o.id, o.name])} />
          <Select label="Section" value={filters.sectionId} onChange={(v) => setFilters({ ...filters, sectionId: v })} options={masters.sections.map((o) => [o.id, o.name])} />
          <Select label="Substation" value={filters.substationId} onChange={(v) => setFilters({ ...filters, substationId: v })} options={masters.substations.map((o) => [o.id, o.name])} />
          <Select label="Employee Type" value={filters.employeeType} onChange={(v) => setFilters({ ...filters, employeeType: v })} options={employeeTypes.map((t) => [t, t])} />
          {filters.employeeType === 'Operator' && <Select label="Shift Logic" value={filters.shiftLogic} onChange={(v) => setFilters({ ...filters, shiftLogic: v })} options={[['roman', 'Logic 1: Roman I/II/III/G'], ['alphabet', 'Logic 2: Alphabet A/B/C/G'], ['weekly', 'Logic 3: Weekly Same Shift']]} />}
          {filters.employeeType === 'Operator' && (
            <Select
              label="General Shift Operator"
              value={filters.generalShiftEmployeeId}
              onChange={(v) => setFilters({ ...filters, generalShiftEmployeeId: v })}
              options={[['', 'Auto (4th by SR No)'], ...eligibleOperatorsSorted.map((emp) => [emp.id, `${emp.srNo} - ${emp.name}`])]}
            />
          )}
        </div>
        <div className="mt-4 flex flex-wrap gap-3">
          <button className="btn-primary" onClick={createAttendance}><ClipboardCheck size={17} /> Generate Attendance</button>
          <span className="text-sm text-slate-500">{eligibleEmployees.length} active employee(s) will be included. Leap years and joining dates are handled automatically.</span>
        </div>
      </Panel>

      <Panel title="Attendance Records">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <select className="input max-w-xl" value={selectedId} onChange={(e) => setSelectedId(e.target.value)}>
            <option value="">Select generated attendance...</option>
            {records.map((record) => <option key={record.id} value={record.id}>{monthNames[record.month]} {record.year} - {record.employeeType} - {getName(state.substations, record.substationId)} - {record.status}</option>)}
          </select>
          {monthRecord && (
            <ActionButtons
              record={monthRecord}
              state={state}
              updateRecord={updateRecord}
              employees={selectedEmployees}
              onDelete={() => deleteAttendance(monthRecord)}
              currentUser={currentUser}
            />
          )}
          {accessibleSubstations.length > 0 && (
            <div className="flex w-full flex-col gap-2 border-t border-slate-200 pt-3 dark:border-slate-700 md:flex-row md:flex-wrap md:items-end">
              <Select
                label="Bulk delete scope (substation)"
                value={bulkSubstationScope}
                onChange={(v) => setBulkSubstationScope(v)}
                options={[['', 'All accessible substations'], ...accessibleSubstations.map((s) => [s.id, s.name])]}
              />
              <button
                type="button"
                className="btn-secondary border-amber-200 text-amber-900 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-200 dark:hover:bg-amber-950/30"
                onClick={deleteAllDraftAttendances}
              >
                <Trash2 size={17} /> Delete all drafts (scoped)
              </button>
              <button
                type="button"
                className="btn-secondary border-red-200 text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950/40"
                onClick={deleteAllAttendances}
              >
                <Trash2 size={17} /> Delete all attendance (scoped)
              </button>
            </div>
          )}
        </div>
        {monthRecord ? (
          <AttendanceEditor
            state={state}
            record={monthRecord}
            updateRecord={updateRecord}
            employees={selectedEmployees}
            currentUser={currentUser}
            attendanceUserCtx={attendanceUserCtx}
          />
        ) : (
          <Empty text="Create or select an attendance month to edit." />
        )}
      </Panel>
    </div>
  );
}

function ActionButtons({ record, updateRecord, state, employees, onDelete, currentUser }) {
  const submit = () => updateRecord({ ...record, status: 'Submitted', locked: true });
  const unlock = () => updateRecord({ ...record, locked: false, status: 'Draft' });
  const printTargetId = `print-report-${record.id}`;
  return (
    <>
      <button className="btn-secondary" onClick={() => exportAttendancePdf(record, state, printTargetId, currentUser)}><FileText size={17} /> PDF</button>
      <button className="btn-secondary" onClick={() => exportAttendanceExcel(record, state, employees, currentUser)}><FileSpreadsheet size={17} /> Excel</button>
      <button className="btn-secondary" onClick={() => window.print()}><Printer size={17} /> Print Preview</button>
      {record.status === 'Draft' && <button className="btn-primary" onClick={submit}><Lock size={17} /> Submit & Lock</button>}
      {record.locked && <button className="btn-secondary" onClick={unlock}><RotateCcw size={17} /> Unlock Draft</button>}
      <button type="button" className="btn-secondary border-red-200 text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950/40" onClick={onDelete}><Trash2 size={17} /> Delete</button>
    </>
  );
}

function AttendanceEditor({ state, record, updateRecord, employees, attendanceUserCtx }) {
  const dayCount = daysInMonth(record.year, record.month);
  const nextMonth = (record.month + 1) % 12;
  const nextYear = record.month === 11 ? record.year + 1 : record.year;
  const advanceRecord = {
    ...record,
    shiftChart: generateShiftChart(employees, nextYear, nextMonth, record.shiftLogic, record.generalShiftEmployeeId),
    month: nextMonth,
    year: nextYear,
  };
  const queueAttendanceSync = (employeeId, day, value, channel) => {
    const employee = employees.find((emp) => emp.id === employeeId);
    const substationId = String(attendanceUserCtx?.substationId || record.substationId || '').trim();
    if (!employee || !substationId) {
      return;
    }
    void persistAttendanceCellChange(
      {
        substationId,
        year: record.year,
        month: record.month,
        day,
        value,
        channel,
        employee,
        employeeId,
        monthRecordId: record.id,
      },
      attendanceUserCtx || { substationId },
    ).catch((error) => {
      console.warn('[Attendance/sync] cell persist failed', error);
    });
  };
  const updateCell = (employeeId, day, value) => {
    if (record.locked) return;
    updateRecord({ ...record, rows: record.rows.map((row) => row.employeeId === employeeId ? { ...row, cells: { ...row.cells, [day]: value } } : row) });
    queueAttendanceSync(employeeId, day, value, 'cells');
  };
  const updateShift = (employeeId, day, value) => {
    if (record.locked) return;
    updateRecord({
      ...record,
      shiftChart: { ...record.shiftChart, [employeeId]: { ...record.shiftChart[employeeId], [day]: value } },
      manualShiftEdits: { ...record.manualShiftEdits, [`${employeeId}-${day}`]: true },
    });
    queueAttendanceSync(employeeId, day, value, 'shiftchart');
  };
  const updateRemark = (value) => {
    if (record.locked) return;
    updateRecord({ ...record, remark: value });
  };
  return (
    <div className="space-y-6">
      <OfficialHeader state={state} record={record} />
      <div className="overflow-auto rounded border border-slate-200 dark:border-slate-800">
        <table className="attendance-table">
          <thead>
            <tr>
              <th className="sticky-col-1">Sr</th>
              <th className="sticky-col-2">Employee / CPF</th>
              <th className="sticky-col-3">Designation</th>
              {Array.from({ length: dayCount }, (_, i) => <th key={i}>{dayName(record.year, record.month, i + 1).slice(0, 3)}<br />{i + 1}</th>)}
              <th>P</th><th>A</th><th>CL</th><th>EL</th><th>HCL</th><th>Other</th><th>Remarks</th>
            </tr>
          </thead>
          <tbody>
            {record.rows.map((row, index) => {
              const employee = employees.find((emp) => emp.id === row.employeeId);
              const isInactive = employee && employee.status !== 'Active';
              const totals = isInactive ? { present: 0, absent: 0, cl: 0, el: 0, hcl: 0, other: 0 } : attendanceTotals(row.cells);
              return (
                <tr key={row.employeeId}>
                  <td className="sticky-col-1">{employee?.srNo ?? index + 1}</td>
                  <td
                    className={`sticky-col-2${employee?.color ? ' employee-cell-tinted' : ''}`}
                    style={{ background: employee?.color || undefined }}
                  >
                    <b>{employee?.name}</b><br /><span className="text-inherit">CPF- {employee?.cpf}</span>
                  </td>
                  <td className="sticky-col-3">{employee?.designation}</td>
                  {Array.from({ length: dayCount }, (_, i) => {
                    const raw = row.cells[i + 1];
                    const shown = isInactive ? '-' : raw;
                    const cellCls = `cell-${shown?.replace('/', '').replace('-', 'dash')}`;
                    return (
                      <td key={i} className={cellCls}>
                        <select
                          disabled={record.locked || isInactive}
                          value={shown}
                          onChange={(e) => updateCell(row.employeeId, i + 1, e.target.value)}
                        >
                          {attendanceValues.map((v) => <option key={v}>{v}</option>)}
                        </select>
                      </td>
                    );
                  })}
                  <td>{totals.present}</td><td>{totals.absent}</td><td>{totals.cl}</td><td>{totals.el}</td><td>{totals.hcl}</td><td>{totals.other}</td><td className="min-w-72 text-left text-xs">{remarksFor(employee, row.cells, record.year, record.month)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {record.employeeType === 'Operator' && (
        <>
          <ShiftEditor title="Same Month Shift Chart" record={record} employees={employees} updateShift={updateShift} state={state} />
          <NightShiftTable record={record} employees={employees} settings={state.settings} updateRecord={updateRecord} />
          <ShiftEditor title={`Advance Shift Chart for ${monthNames[nextMonth]} ${nextYear}`} record={advanceRecord} employees={employees} state={state} readOnly />
        </>
      )}
      <Panel title="Certificate / Remark (Manual Editable)">
        <label className="field-label">Remark</label>
        <textarea
          className="input min-h-24"
          disabled={record.locked}
          value={record.remark ?? defaultRemarkText}
          onChange={(e) => updateRemark(e.target.value)}
          placeholder={defaultRemarkText}
        />
        <p className="mt-2 text-xs text-slate-500">
          If empty, default remark is used in Print, PDF, and Excel.
        </p>
      </Panel>
      <div className="print-root-mount">
        <Panel title="Print / PDF Shared Preview">
          <div className="print-preview-frame rounded border border-dashed border-slate-200 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-900/40">
            <ReportPrintTemplate id={`print-report-${record.id}`} record={record} advanceRecord={advanceRecord} state={state} employees={employees} />
          </div>
        </Panel>
      </div>
    </div>
  );
}

/** Sample PDF: row1 = weekday (vertical), row2 = date; Sr/Name/Desig rowspan 2 */
function PrintTwoRowDayThead({ year, monthIndex, dayCount }) {
  return (
    <thead>
      <tr>
        <th rowSpan={2} scope="col" className="print-th-corner">Sr.<br />No.</th>
        <th rowSpan={2} scope="col" className="print-th-name">Employee Name</th>
        <th rowSpan={2} scope="col" className="print-th-des">Desig.</th>
        {Array.from({ length: dayCount }, (_, i) => (
          <th key={`wd-${i}`} scope="col" className="print-th-day-wd">
            <span className="print-day-wd-vertical">{dayName(year, monthIndex, i + 1).slice(0, 3).toUpperCase()}</span>
          </th>
        ))}
      </tr>
      <tr>
        {Array.from({ length: dayCount }, (_, i) => (
          <th key={`dn-${i}`} scope="col" className="print-th-day-num">{String(i + 1).padStart(2, '0')}</th>
        ))}
      </tr>
    </thead>
  );
}

function ReportSignatureFooter({ labels }) {
  if (!labels?.length) return null;
  return (
    <div className="print-signatures-bottom">
      {labels.map((label) => (
        <div key={label} className="print-sig-unit">
          <div className="print-sig-line" />
          <div className="print-sig-label">{label}</div>
        </div>
      ))}
    </div>
  );
}

function ReportPrintTemplate({ id, record, advanceRecord, state, employees }) {
  const dayCount = daysInMonth(record.year, record.month);
  const advanceDayCount = daysInMonth(advanceRecord.year, advanceRecord.month);
  const remarkBodyPrint = printSampleRemarkBody(record, employees);
  const nightRows = getNightAllowanceRows(record, employees, state.settings);
  const reportFooterSignatures = ['Sub-Station Incharge', 'DYEE'];
  const monthLine = `${monthShortNames[record.month]} ${record.year}`;

  return (
    <div id={id} className="print-report-wrapper text-slate-900">
      <div className="print-page">
        <div className="print-page-inner">
          <header className="print-doc-header">
            <div className="print-doc-title">MAHARASHTRA STATE ELECTRICITY DISTRIBUTION CO. LTD</div>
            <div className="print-doc-sub">{getName(state.substations, record.substationId)}</div>
            <div className="print-doc-heading">ATTENDENCE &amp; DUTY CHART FOR THE MONTH OF {monthLine.toUpperCase()}</div>
          </header>

          <div className="print-table-wrap">
            <table className="print-grid print-grid-main">
              <colgroup>
                <col className="print-col-sr" />
                <col className="print-col-emp" />
                <col className="print-col-des" />
                <col span={dayCount} className="print-col-days" />
              </colgroup>
              <PrintTwoRowDayThead year={record.year} monthIndex={record.month} dayCount={dayCount} />
              <tbody>
                {record.rows.map((row, index) => {
                  const emp = employees.find((entry) => entry.id === row.employeeId);
                  const isInactive = emp && emp.status !== 'Active';
                  return (
                    <tr key={row.employeeId}>
                      <td className="print-td-sr">{emp?.srNo ?? index + 1}</td>
                      <td className="print-td-emp">
                        <span className="print-emp-name">{emp?.name}</span>
                        <span className="print-emp-cpf">CPF- {emp?.cpf}</span>
                      </td>
                      <td className="print-td-center">{emp?.designation}</td>
                      {Array.from({ length: dayCount }, (_, i) => <td key={`ac-${i}`} className="print-td-mark">{isInactive ? '-' : row.cells[i + 1]}</td>)}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {record.employeeType === 'Operator' && (
            <>
              <h3 className="print-section-title">SHIFTCHART FOR THE MONTH OF {monthLine.toUpperCase()}</h3>
              <div className="print-table-wrap">
                <table className="print-grid print-grid-main">
                  <colgroup>
                    <col className="print-col-sr" />
                    <col className="print-col-emp" />
                    <col className="print-col-des" />
                    <col span={dayCount} className="print-col-days" />
                  </colgroup>
                  <PrintTwoRowDayThead year={record.year} monthIndex={record.month} dayCount={dayCount} />
                  <tbody>
                    {employees.map((emp, index) => (
                      <tr key={emp.id}>
                        <td className="print-td-sr">{emp.srNo ?? index + 1}</td>
                        <td className="print-td-emp">
                          <span className="print-emp-name">{emp.name}</span>
                          <span className="print-emp-cpf">CPF- {emp.cpf}</span>
                        </td>
                        <td className="print-td-center">{emp.designation}</td>
                        {Array.from({ length: dayCount }, (_, i) => <td key={`sc-${i}`} className="print-td-mark">{record.shiftChart[emp.id]?.[i + 1] || ''}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="print-lower-grid">
                <div className="print-lower-left">
                  <div className="print-ns-title">NIGHT SHIFT ALLOWANCE</div>
                  <table className="print-grid print-grid-night">
                    <colgroup>
                      <col className="print-night-sr" />
                      <col className="print-night-name" />
                      <col className="print-night-num" />
                      <col className="print-night-num" />
                      <col className="print-night-num" />
                    </colgroup>
                    <thead>
                      <tr>
                        <th scope="col">Sr.</th>
                        <th scope="col">Employee Name</th>
                        <th scope="col">No. of Night</th>
                        <th scope="col">Rate</th>
                        <th scope="col">Amt</th>
                      </tr>
                    </thead>
                    <tbody>
                      {nightRows.map((row) => (
                        <tr key={row.key}>
                          <td className="print-td-sr">{row.srNo}</td>
                          <td className="print-td-center">{row.name}</td>
                          <td className="print-td-mark">{row.nightCount}</td>
                          <td className="print-td-mark">{row.rate}</td>
                          <td className="print-td-mark">{row.amount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="print-lower-right print-cert-remark">
                  <div><b>Certificate :</b> {defaultRemarkText}</div>
                  <div className="mt-1"><b>Remark :</b> {remarkBodyPrint || '\u00a0'}</div>
                </div>
              </div>
            </>
          )}

          {record.employeeType !== 'Operator' && (
            <footer className="print-doc-footer print-doc-footer--simple">
              <div className="print-cert-remark">
                <div><b>Certificate :</b> {defaultRemarkText}</div>
                <div className="mt-1"><b>Remark :</b> {remarkBodyPrint || '\u00a0'}</div>
              </div>
              <ReportSignatureFooter labels={reportFooterSignatures} />
            </footer>
          )}

          {record.employeeType === 'Operator' && (
            <footer className="print-doc-footer print-doc-footer--sig-only">
              <ReportSignatureFooter labels={reportFooterSignatures} />
            </footer>
          )}
        </div>
      </div>

      {record.employeeType === 'Operator' && (
        <div className="print-page page-break">
          <div className="print-page-inner">
            <header className="print-doc-header">
              <div className="print-doc-title">MAHARASHTRA STATE ELECTRICITY DISTRIBUTION CO. LTD</div>
              <div className="print-doc-sub">{getName(state.substations, record.substationId)}</div>
              <div className="print-doc-heading">ADVANCE SHIFTCHART FOR THE MONTH OF {`${monthShortNames[advanceRecord.month]} ${advanceRecord.year}`.toUpperCase()}</div>
            </header>
            <div className="print-table-wrap">
              <table className="print-grid print-grid-main">
                <colgroup>
                  <col className="print-col-sr" />
                  <col className="print-col-emp" />
                  <col className="print-col-des" />
                  <col span={advanceDayCount} className="print-col-days" />
                </colgroup>
                <PrintTwoRowDayThead year={advanceRecord.year} monthIndex={advanceRecord.month} dayCount={advanceDayCount} />
                <tbody>
                  {employees.map((emp, index) => (
                    <tr key={`adv-${emp.id}`}>
                      <td className="print-td-sr">{emp.srNo ?? index + 1}</td>
                      <td className="print-td-emp">
                        <span className="print-emp-name">{emp.name}</span>
                        <span className="print-emp-cpf">CPF- {emp.cpf}</span>
                      </td>
                      <td className="print-td-center">{emp.designation}</td>
                      {Array.from({ length: advanceDayCount }, (_, i) => <td key={`adv-cell-${i}`} className="print-td-mark">{advanceRecord.shiftChart[emp.id]?.[i + 1] || ''}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <footer className="print-doc-footer print-doc-footer--page2">
              <ReportSignatureFooter labels={reportFooterSignatures} />
            </footer>
          </div>
        </div>
      )}
      <div className="hidden">
        {state.settings.pdfFooter}
      </div>
    </div>
  );
}

function OfficialHeader({ state, record }) {
  return (
    <div className="rounded border border-slate-200 bg-white p-4 text-center dark:border-slate-800 dark:bg-slate-900">
      <h2 className="text-lg font-bold">{state.settings.pdfHeader}</h2>
      <p className="text-sm text-slate-600 dark:text-slate-300">{getName(state.offices, record.officeId)} | {getName(state.substations, record.substationId)} | {getName(state.divisions, record.divisionId)} | {getName(state.subdivisions, record.subdivisionId)} | {getName(state.sections, record.sectionId)}</p>
      <p className="mt-1 font-semibold">Attendance for the Month: {monthNames[record.month]} {record.year}</p>
      <div className="mt-2"><StatusPill status={record.status} /> {record.locked && <span className="ml-2 text-xs text-slate-500">Locked</span>}</div>
    </div>
  );
}

function ShiftEditor({ title, record, employees, updateShift, state, readOnly = false }) {
  const dayCount = daysInMonth(record.year, record.month);
  const values = record.shiftLogic === 'roman' ? ['I', 'II', 'III', 'G', 'W/O'] : ['A', 'B', 'C', 'G', 'W/O'];
  return (
    <div>
      <h3 className="mb-3 font-semibold">{title}</h3>
      <div className="overflow-auto rounded border border-slate-200 dark:border-slate-800">
        <table className="attendance-table">
          <thead><tr><th className="sticky-col-1">Sr</th><th className="sticky-col-2">Employee / CPF</th><th className="sticky-col-3">Designation</th>{Array.from({ length: dayCount }, (_, i) => <th key={i}>{i + 1}</th>)}</tr></thead>
          <tbody>
            {employees.map((employee, index) => (
              <tr key={employee.id}>
                <td className="sticky-col-1">{employee.srNo ?? index + 1}</td>
                <td className="sticky-col-2"><b>{employee.name}</b><br /><span>CPF- {employee.cpf}</span></td>
                <td className="sticky-col-3">{employee.designation}</td>
                {Array.from({ length: dayCount }, (_, i) => {
                  const val = record.shiftChart[employee.id]?.[i + 1] || 'G';
                  return <td key={i} className={`${shiftClass(val)} ${record.manualShiftEdits?.[`${employee.id}-${i + 1}`] ? 'manual-edit' : ''}`}>{readOnly ? val : <select value={val} onChange={(e) => updateShift(employee.id, i + 1, e.target.value)}>{values.map((v) => <option key={v}>{v}</option>)}</select>}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function NightShiftTable({ record, employees, settings, updateRecord }) {
  const rows = getNightAllowanceRows(record, employees, settings);
  const updateOverride = (employeeId, field, value) => {
    if (record.locked) return;
    const parsed = Number(value);
    const safeValue = Number.isFinite(parsed) ? parsed : 0;
    updateRecord({
      ...record,
      nightAllowanceOverrides: {
        ...(record.nightAllowanceOverrides || {}),
        [employeeId]: {
          ...(record.nightAllowanceOverrides?.[employeeId] || {}),
          [field]: safeValue,
        },
      },
    });
  };
  return (
    <div>
      <h3 className="mb-3 font-semibold">Night Shift Calculation</h3>
      <div className="overflow-x-auto rounded border border-slate-200 dark:border-slate-800">
        <table className="table">
          <thead><tr><th>Sr. No.</th><th>Employee Name</th><th>Total Night Shift ({settings.nightShift})</th><th>Rate</th><th>Amount</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <td>{row.srNo}</td>
                <td>{row.name}</td>
                <td><input disabled={record.locked} className="input max-w-28" type="number" value={row.nightCount} onChange={(e) => updateOverride(row.key, 'nightCount', e.target.value)} /></td>
                <td><input disabled={record.locked} className="input max-w-28" type="number" value={row.rate} onChange={(e) => updateOverride(row.key, 'rate', e.target.value)} /></td>
                <td>{row.amount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const EMPLOYEE_TYPE_TAB_LABELS = { Operator: 'Operator', 'Technician & Engineering': 'Technician', Apprentice: 'Apprentice', Outsourcing: 'Outsourcing' };

function resolveEmployeeType(emp) {
  const raw = emp.employeeType || emp.type || emp.category || '';
  if (employeeTypes.includes(raw)) return raw;
  const lc = String(raw).toLowerCase();
  for (const t of employeeTypes) {
    if (t.toLowerCase() === lc) return t;
  }
  return 'Operator';
}

function sortEmployeesWithinType(list) {
  return [...list].sort((a, b) => {
    const sA = Number(a.srNo || 0);
    const sB = Number(b.srNo || 0);
    if (sA !== sB) return sA - sB;
    if (a.createdAt && b.createdAt) return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
    return (a.name || '').localeCompare(b.name || '');
  });
}

function EmployeeTypeTabs({ selected, onChange }) {
  return (
    <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
      {employeeTypes.map((t) => (
        <button
          key={t}
          className={`whitespace-nowrap rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
            selected === t
              ? 'bg-blue-600 text-white shadow-sm'
              : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
          }`}
          onClick={() => onChange(t)}
        >
          {EMPLOYEE_TYPE_TAB_LABELS[t] || t}
        </button>
      ))}
    </div>
  );
}

function Employees({ state, setState, currentUser, recordDeniedAction }) {
  const [selectedEmployeeType, setSelectedEmployeeType] = useState('Operator');
  const [editingId, setEditingId] = useState('');
  const [query, setQuery] = useState('');
  const masters = filteredMastersForUser(state, currentUser);

  const accessibleEmployees = useMemo(
    () => state.employees.filter((e) => canAccessEmployee(e, currentUser)),
    [state.employees, currentUser],
  );

  const filteredByType = useMemo(
    () => sortEmployeesWithinType(accessibleEmployees.filter((e) => resolveEmployeeType(e) === selectedEmployeeType)),
    [accessibleEmployees, selectedEmployeeType],
  );

  const displayedEmployees = useMemo(
    () =>
      filteredByType.filter((employee) =>
        [employee.name, employee.cpf, employee.designation, getName(state.substations, employee.substationId)]
          .join(' ')
          .toLowerCase()
          .includes(query.toLowerCase()),
      ),
    [filteredByType, query, state.substations],
  );

  const makeEmptyEmployee = (type) => ({
    srNo: '',
    name: '',
    cpf: '',
    employeeType: type,
    designation: designationsByType[type]?.[0] || '',
    officeId: state.offices[0]?.id || '',
    divisionId: state.divisions[0]?.id || '',
    subdivisionId: state.subdivisions[0]?.id || '',
    sectionId: state.sections[0]?.id || '',
    substationId: state.substations[0]?.id || '',
    mobile: '',
    email: '',
    address: '',
    joiningDate: new Date().toISOString().slice(0, 10),
    dob: '',
    companyName: '',
    weeklyOff: 'Sunday',
    status: 'Active',
    remarks: '',
    color: '#dcfce7',
  });

  const [form, setForm] = useState(() => makeEmptyEmployee(selectedEmployeeType));

  useEffect(() => {
    if (!editingId) {
      setForm(makeEmptyEmployee(selectedEmployeeType));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedEmployeeType]);

  const save = () => {
    if (editingId) {
      const prevRow = state.employees.find((e) => e.id === editingId);
      if (!prevRow || !canAccessEmployee(prevRow, currentUser)) {
        recordDeniedAction('Employee edit denied', { entityType: 'employee', entityId: editingId });
        return;
      }
    }
    const payload = {
      ...form,
      employeeType: form.employeeType || selectedEmployeeType,
      id: editingId || makeId('emp'),
      designation: form.designation || designationsByType[form.employeeType]?.[0] || '',
      createdByUserId:
        editingId
          ? (state.employees.find((e) => e.id === editingId)?.createdByUserId ?? currentUser.id)
          : currentUser.id,
    };
    setState(
      (prev) => ({
        ...prev,
        employees: editingId ? prev.employees.map((emp) => (emp.id === editingId ? payload : emp)) : [payload, ...prev.employees],
      }),
      editingId ? 'Edited employee' : 'Created employee',
      { entityType: 'employee', entityId: payload.id },
    );
    setEditingId('');
    setSelectedEmployeeType(payload.employeeType || selectedEmployeeType);
    setForm(makeEmptyEmployee(payload.employeeType || selectedEmployeeType));
  };
  const edit = (employee) => {
    if (!canAccessEmployee(employee, currentUser)) return recordDeniedAction('Employee edit denied', { entityType: 'employee', entityId: employee.id });
    setEditingId(employee.id);
    setForm({ ...employee, employeeType: resolveEmployeeType(employee) });
  };
  const remove = (id) => {
    const emp = state.employees.find((e) => e.id === id);
    if (!emp || !canAccessEmployee(emp, currentUser)) return recordDeniedAction('Employee delete denied', { entityType: 'employee', entityId: id });
    setState((prev) => ({ ...prev, employees: prev.employees.filter((e) => e.id !== id) }), 'Deleted employee', { entityType: 'employee', entityId: id });
  };
  const importExcel = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const workbook = XLSX.read(reader.result, { type: 'array' });
      const rows = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]);
      const imported = rows.map((row) => ({
        ...makeEmptyEmployee(row['Employee Type'] || selectedEmployeeType),
        id: makeId('emp'),
        name: row['Employee Name'] || row.name || '',
        cpf: row['CPF No.'] || row.cpf || '',
        employeeType: row['Employee Type'] || selectedEmployeeType,
        designation: row.Designation || designationsByType[selectedEmployeeType]?.[0] || '',
        createdByUserId: currentUser.id,
      }));
      setState((prev) => ({ ...prev, employees: [...imported, ...prev.employees] }), 'Imported employees from Excel');
    };
    reader.readAsArrayBuffer(file);
  };
  return (
    <div className="grid gap-5 xl:grid-cols-[420px_1fr]">
      <Panel title={editingId ? 'Edit Employee' : `Add Employee — ${EMPLOYEE_TYPE_TAB_LABELS[selectedEmployeeType] || selectedEmployeeType}`}>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
          <Input label="Employee Name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} />
          <Input label="CPF No. / Employee ID" value={form.cpf} onChange={(v) => setForm({ ...form, cpf: v })} />
          <Select label="Employee Type" value={form.employeeType} onChange={(v) => setForm({ ...form, employeeType: v, designation: designationsByType[v]?.[0] || '' })} options={employeeTypes.map((t) => [t, t])} />
          <Select label="Designation" value={form.designation} onChange={(v) => setForm({ ...form, designation: v })} options={(designationsByType[form.employeeType] || []).map((d) => [d, d])} />
          <Select label="Office" value={form.officeId} onChange={(v) => setForm({ ...form, officeId: v })} options={masters.offices.map((o) => [o.id, o.name])} />
          <Select label="Division" value={form.divisionId} onChange={(v) => setForm({ ...form, divisionId: v })} options={masters.divisions.map((o) => [o.id, o.name])} />
          <Select label="Sub-Division" value={form.subdivisionId} onChange={(v) => setForm({ ...form, subdivisionId: v })} options={masters.subdivisions.map((o) => [o.id, o.name])} />
          <Select label="Section" value={form.sectionId} onChange={(v) => setForm({ ...form, sectionId: v })} options={masters.sections.map((o) => [o.id, o.name])} />
          <Select label="Substation" value={form.substationId} onChange={(v) => setForm({ ...form, substationId: v })} options={masters.substations.map((o) => [o.id, o.name])} />
          <Input label="Mobile No." value={form.mobile} onChange={(v) => setForm({ ...form, mobile: v })} />
          <Input label="Email" value={form.email} onChange={(v) => setForm({ ...form, email: v })} />
          <Input label="Address" value={form.address} onChange={(v) => setForm({ ...form, address: v })} />
          <Input label="Joining Date" type="date" value={form.joiningDate} onChange={(v) => setForm({ ...form, joiningDate: v })} />
          <Input label="Date of Birth" type="date" value={form.dob} onChange={(v) => setForm({ ...form, dob: v })} />
          {form.employeeType === 'Outsourcing' && <Input label="Company Name" value={form.companyName} onChange={(v) => setForm({ ...form, companyName: v })} />}
          <Select label="Weekly Off Day" value={form.weeklyOff} onChange={(v) => setForm({ ...form, weeklyOff: v })} options={weekDays.map((d) => [d, d])} />
          <Select label="Status" value={form.status} onChange={(v) => setForm({ ...form, status: v })} options={['Active', 'Inactive'].map((d) => [d, d])} />
          <Input label="Employee Color" type="color" value={form.color} onChange={(v) => setForm({ ...form, color: v })} />
          <Input label="Remarks" value={form.remarks} onChange={(v) => setForm({ ...form, remarks: v })} />
        </div>
        <button className="btn-primary mt-4 w-full" onClick={save}><Save size={17} /> Save Employee</button>
      </Panel>
      <Panel title="Employee Master">
        <EmployeeTypeTabs selected={selectedEmployeeType} onChange={setSelectedEmployeeType} />
        <div className="mb-4 flex flex-wrap gap-3">
          <div className="relative flex-1"><Search className="absolute left-3 top-3 text-slate-400" size={17} /><input className="input pl-9" placeholder="Search by name, CPF, designation, substation..." value={query} onChange={(e) => setQuery(e.target.value)} /></div>
          <label className="btn-secondary cursor-pointer"><Upload size={17} /> Import Excel<input className="hidden" type="file" accept=".xlsx,.xls,.csv" onChange={importExcel} /></label>
          <button className="btn-secondary" onClick={() => exportEmployeesExcel(displayedEmployees, state)}><Download size={17} /> Export Excel</button>
          <button className="btn-secondary" onClick={() => bulkWeeklyOff(setState, currentUser)}><CalendarDays size={17} /> Bulk Weekly Off</button>
        </div>
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th>Sr</th><th>Name / CPF</th><th>Designation</th><th>Office/Substation</th><th>Service</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {displayedEmployees.map((emp, idx) => <tr key={emp.id}><td>{idx + 1}</td><td><b>{emp.name}</b><br /><span className="text-xs">CPF- {emp.cpf}</span></td><td>{emp.designation}</td><td>{getName(state.offices, emp.officeId)}<br /><span className="text-xs">{getName(state.substations, emp.substationId)}</span></td><td>{serviceText(emp.joiningDate)}</td><td>{emp.status}</td><td><button className="link" onClick={() => edit(emp)}>Edit</button> <button className="link text-red-600" onClick={() => remove(emp.id)}>Delete</button></td></tr>)}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-slate-400">{displayedEmployees.length} {EMPLOYEE_TYPE_TAB_LABELS[selectedEmployeeType] || selectedEmployeeType} employee(s)</p>
      </Panel>
    </div>
  );
}

function bulkWeeklyOff(setState, currentUser) {
  const day = prompt('Enter weekly off day for all active employees in your scope (Sunday to Saturday):', 'Sunday');
  if (!weekDays.includes(day)) return;
  setState(
    (prev) => ({
      ...prev,
      employees: prev.employees.map((employee) => {
        if (employee.status !== 'Active' || !canAccessEmployee(employee, currentUser)) return employee;
        return { ...employee, weeklyOff: day };
      }),
    }),
    'Bulk weekly off update',
  );
}

function Masters({ state, setState, currentUser, recordDeniedAction }) {
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <MasterPanel title="Offices" keyName="offices" fields={['name', 'address', 'contact']} state={state} setState={setState} currentUser={currentUser} recordDeniedAction={recordDeniedAction} />
      <MasterPanel title="Divisions" keyName="divisions" fields={['name', 'officeId']} state={state} setState={setState} currentUser={currentUser} recordDeniedAction={recordDeniedAction} />
      <MasterPanel title="Sub-Divisions" keyName="subdivisions" fields={['name', 'divisionId']} state={state} setState={setState} currentUser={currentUser} recordDeniedAction={recordDeniedAction} />
      <MasterPanel title="Sections" keyName="sections" fields={['name', 'subdivisionId']} state={state} setState={setState} currentUser={currentUser} recordDeniedAction={recordDeniedAction} />
      <MasterPanel title="Substations" keyName="substations" fields={['name', 'sectionId', 'address', 'contact']} state={state} setState={setState} currentUser={currentUser} recordDeniedAction={recordDeniedAction} />
    </div>
  );
}

function MasterPanel({ title, keyName, fields, state, setState, currentUser, recordDeniedAction }) {
  const [form, setForm] = useState(Object.fromEntries(fields.map((field) => [field, ''])));
  const [editingId, setEditingId] = useState('');
  const masters = filteredMastersForUser(state, currentUser);
  const rows = isMainAdmin(currentUser) ? state[keyName] : state[keyName].filter((row) => canAccessMasterRecord(row, currentUser));
  const save = () => {
    if (editingId) {
      const existing = state[keyName].find((x) => x.id === editingId);
      if (!existing || !canAccessMasterRecord(existing, currentUser)) {
        recordDeniedAction(`${title} edit denied`, { entityType: keyName, entityId: editingId });
        return;
      }
    }
    const id = editingId || makeId(keyName);
    const owner = editingId
      ? (state[keyName].find((x) => x.id === editingId)?.createdByUserId ?? currentUser.id)
      : currentUser.id;
    const payload = { ...form, id, createdByUserId: owner };
    setState(
      (prev) => ({
        ...prev,
        [keyName]: editingId
          ? prev[keyName].map((x) => (x.id === editingId ? payload : x))
          : [payload, ...prev[keyName]],
      }),
      editingId ? `Edited ${title}` : `Created ${title}`,
      { entityType: keyName, entityId: id },
    );
    setEditingId('');
    setForm(Object.fromEntries(fields.map((field) => [field, ''])));
  };
  const beginEdit = (item) => {
    if (!canAccessMasterRecord(item, currentUser)) {
      recordDeniedAction(`${title} edit denied`, { entityType: keyName, entityId: item.id });
      return;
    }
    setEditingId(item.id);
    setForm(Object.fromEntries(fields.map((f) => [f, item[f] ?? ''])));
  };
  const remove = (item) => {
    if (!canAccessMasterRecord(item, currentUser)) {
      recordDeniedAction(`${title} delete denied`, { entityType: keyName, entityId: item.id });
      return;
    }
    if (!window.confirm(`Delete this ${title.slice(0, -1)} record?`)) return;
    setState(
      (prev) => ({ ...prev, [keyName]: prev[keyName].filter((x) => x.id !== item.id) }),
      `Deleted ${title}`,
      { entityType: keyName, entityId: item.id },
    );
  };
  const optionsByField = {
    officeId: [['', '— Select —'], ...masters.offices.map((x) => [x.id, x.name])],
    divisionId: [['', '— Select —'], ...masters.divisions.map((x) => [x.id, x.name])],
    subdivisionId: [['', '— Select —'], ...masters.subdivisions.map((x) => [x.id, x.name])],
    sectionId: [['', '— Select —'], ...masters.sections.map((x) => [x.id, x.name])],
  };
  return (
    <Panel title={title}>
      <div className="grid gap-3 md:grid-cols-2">
        {fields.map((field) => (
          optionsByField[field]
            ? <Select key={field} label={field.replace('Id', '').replace(/^\w/, (c) => c.toUpperCase())} value={form[field]} onChange={(v) => setForm({ ...form, [field]: v })} options={optionsByField[field]} />
            : <Input key={field} label={field.replace('Id', '').replace(/^\w/, (c) => c.toUpperCase())} value={form[field]} onChange={(v) => setForm({ ...form, [field]: v })} />
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <button className="btn-primary" onClick={save}>{editingId ? `Update ${title}` : `Add ${title}`}</button>
        {editingId && <button className="btn-secondary" onClick={() => { setEditingId(''); setForm(Object.fromEntries(fields.map((field) => [field, '']))); }}>Cancel</button>}
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              {fields.map((f) => <th key={f}>{f}</th>)}
              {isMainAdmin(currentUser) && <th>Created By</th>}
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((item) => (
              <tr key={item.id}>
                {fields.map((f) => <td key={f}>{item[f]}</td>)}
                {isMainAdmin(currentUser) && <td>{state.users.find((u) => u.id === item.createdByUserId)?.email || '-'}</td>}
                <td>
                  <button className="link" onClick={() => beginEdit(item)}>Edit</button>{' '}
                  <button className="link text-red-600" onClick={() => remove(item)}>Delete</button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={fields.length + (isMainAdmin(currentUser) ? 2 : 1)} className="text-center text-slate-500">No records in your scope.</td></tr>}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function UsersAccess({ state, setState, currentUser }) {
  if (!isMainAdmin(currentUser)) {
    return (
      <Panel title="Users">
        <Empty text="User management is restricted to Main Admin." />
      </Panel>
    );
  }
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'Office Admin', officeIds: [], divisionIds: [], subdivisionIds: [], sectionIds: [], substationIds: [] });
  const save = async () => {
    const user = { id: makeId('user'), name: form.name, email: form.email, role: form.role, passwordHash: await sha256(form.password), forcePasswordChange: true, active: true, assignments: { officeIds: form.officeIds, divisionIds: form.divisionIds, subdivisionIds: form.subdivisionIds, sectionIds: form.sectionIds, substationIds: form.substationIds } };
    setState((prev) => ({ ...prev, users: [user, ...prev.users] }), 'Created user');
    setForm({ ...form, name: '', email: '', password: '' });
  };
  return (
    <div className="grid gap-5 xl:grid-cols-[420px_1fr]">
      <Panel title="Create User">
        <Input label="Name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} />
        <Input label="Email" value={form.email} onChange={(v) => setForm({ ...form, email: v })} />
        <Input label="Temporary Password" type="password" value={form.password} onChange={(v) => setForm({ ...form, password: v })} />
        <Select label="Role" value={form.role} onChange={(v) => setForm({ ...form, role: v })} options={roles.map((r) => [r, r])} />
        <AssignmentPicker label="Office Access" items={state.offices} value={form.officeIds} onChange={(v) => setForm({ ...form, officeIds: v })} />
        <AssignmentPicker label="Substation Access" items={state.substations} value={form.substationIds} onChange={(v) => setForm({ ...form, substationIds: v })} />
        <button
          className="btn-primary mt-4 w-full"
          onClick={save}
        >
          Create User
        </button>
        <p className="mt-3 text-xs text-slate-500">Temporary passwords are accepted only for first login and are not shown again.</p>
      </Panel>
      <Panel title="Users & Role Based Access">
        <table className="table"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Access</th><th>Status</th><th>Action</th></tr></thead><tbody>{state.users.map((user) => <tr key={user.id}><td>{user.name}</td><td>{user.email}</td><td>{user.role}</td><td>{user.role === 'Main Admin' ? 'All offices and substations' : `${user.assignments.officeIds.length} office(s), ${user.assignments.substationIds.length} substation(s)`}</td><td>{user.active ? 'Active' : 'Inactive'}</td><td>{user.role !== 'Main Admin' && <button className="link text-red-600" onClick={() => setState((prev) => ({ ...prev, users: prev.users.filter((u) => u.id !== user.id) }), 'Deleted user')}>Delete</button>}</td></tr>)}</tbody></table>
      </Panel>
    </div>
  );
}

function AssignmentPicker({ label, items, value, onChange }) {
  return (
    <div className="mt-4">
      <label className="field-label">{label}</label>
      <div className="max-h-36 overflow-auto rounded border border-slate-200 p-2 dark:border-slate-700">
        {items.map((item) => <label key={item.id} className="flex gap-2 py-1 text-sm"><input type="checkbox" checked={value.includes(item.id)} onChange={(e) => onChange(e.target.checked ? [...value, item.id] : value.filter((id) => id !== item.id))} /> {item.name}</label>)}
      </div>
    </div>
  );
}

function Approvals({ state, setState, currentUser }) {
  if (!isMainAdmin(currentUser)) {
    return (
      <Panel title="Approvals">
        <Empty text="The approval queue is visible to Main Admin only." />
      </Panel>
    );
  }
  const decide = (record, status) => {
    const rejectionRemark = status === 'Rejected' ? prompt('Enter rejection remark:', 'Please correct attendance entries.') || '' : '';
    setState((prev) => ({ ...prev, attendanceMonths: prev.attendanceMonths.map((item) => item.id === record.id ? { ...item, status, rejectionRemark, locked: status === 'Approved' } : item) }), `${status} attendance`);
  };
  return (
    <Panel title="Main Admin Approval Queue">
      <table className="table"><thead><tr><th>Month</th><th>Office/Substation</th><th>Type</th><th>Status</th><th>Rejection Remark</th><th>Action</th></tr></thead><tbody>{state.attendanceMonths.map((record) => <tr key={record.id}><td>{monthNames[record.month]} {record.year}</td><td>{getName(state.offices, record.officeId)}<br /><span className="text-xs">{getName(state.substations, record.substationId)}</span></td><td>{record.employeeType}</td><td><StatusPill status={record.status} /></td><td>{record.rejectionRemark}</td><td><button className="link" onClick={() => decide(record, 'Approved')}>Approve</button> <button className="link text-red-600" onClick={() => decide(record, 'Rejected')}>Reject</button></td></tr>)}</tbody></table>
    </Panel>
  );
}

function SettingsView({ state, setState, currentUser }) {
  const [password, setPassword] = useState('');
  const updateSetting = (key, value) => setState((prev) => ({ ...prev, settings: { ...prev.settings, [key]: value } }), `Changed setting ${key}`);
  const changePassword = async () => {
    if (password.length < 8) return alert('Password must be at least 8 characters.');
    const passwordHash = await sha256(password);
    setState((prev) => ({ ...prev, users: prev.users.map((u) => u.id === currentUser.id ? { ...u, passwordHash, forcePasswordChange: false } : u) }), 'Changed own password');
    setPassword('');
  };
  const backup = () => {
    if (!isMainAdmin(currentUser)) return alert('Full database backup/export is restricted to Main Admin.');
    downloadBlob(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }), `attendance-backup-${Date.now()}.json`);
  };
  const restore = (event) => {
    if (!isMainAdmin(currentUser)) return alert('Restore is restricted to Main Admin.');
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = JSON.parse(reader.result);
      if (!Array.isArray(parsed.overtimeStatements)) parsed.overtimeStatements = [];
      setState(migrateOwnershipState(parsed), 'Restored backup');
    };
    reader.readAsText(file);
  };
  const clearAllBusinessData = () => {
    if (!window.confirm('Clear ALL offices, divisions, sub-divisions, sections, substations, employees, attendance months, and audit log?\n\nUsers and app settings will be kept.\n\nThis cannot be undone. Take a backup first.')) return;
    if (!window.confirm('Final confirmation: permanently erase all master and employee data?')) return;
    setState((prev) => ({
      ...prev,
      offices: [],
      divisions: [],
      subdivisions: [],
      sections: [],
      substations: [],
      employees: [],
      attendanceMonths: [],
      overtimeStatements: [],
      auditLogs: [],
    }), 'Cleared all business data');
  };
  const restoreSampleBusinessData = () => {
    if (
      !window.confirm(
        'Replace offices, divisions, sub-divisions, sections, substations, and employees with the built-in sample data (Nagpur demo)?\n\nCurrent attendance months will be cleared. Users and app settings are kept.',
      )
    )
      return;
    if (!window.confirm('Final confirmation: restore sample masters and employees?')) return;
    const sample = JSON.parse(JSON.stringify({ ...starterMasters, employees: starterEmployees }));
    setState(
      (prev) => ({
        ...prev,
        offices: sample.offices,
        divisions: sample.divisions,
        subdivisions: sample.subdivisions,
        sections: sample.sections,
        substations: sample.substations,
        employees: sample.employees,
        attendanceMonths: [],
        overtimeStatements: [],
      }),
      'Restored sample business data',
    );
  };
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Panel title="Appearance & Defaults">
        <Select label="Theme Color" value={state.settings.themeColor} onChange={(v) => updateSetting('themeColor', v)} options={themeOptions.map((t) => [t.value, t.name])} />
        <label className="mt-4 flex items-center gap-2 text-sm"><input type="checkbox" checked={state.settings.darkMode} onChange={(e) => updateSetting('darkMode', e.target.checked)} /> Dark mode</label>
        <Select label="Language" value={state.settings.language} onChange={(v) => updateSetting('language', v)} options={[['English', 'English'], ['Marathi', 'Marathi']]} />
        <Select label="Default Shift Logic" value={state.settings.defaultShiftLogic} onChange={(v) => updateSetting('defaultShiftLogic', v)} options={[['roman', 'Roman'], ['alphabet', 'Alphabet'], ['weekly', 'Weekly Same Shift']]} />
        <Select label="Night Shift" value={state.settings.nightShift} onChange={(v) => updateSetting('nightShift', v)} options={['I', 'II', 'III', 'I+III', 'A', 'B', 'C', 'A+C'].map((v) => [v, v])} />
        <Input label="Night Shift Rate" type="number" value={state.settings.nightRate} onChange={(v) => updateSetting('nightRate', Number(v))} />
        <Input label="PDF Watermark" value={state.settings.watermark} onChange={(v) => updateSetting('watermark', v)} />
      </Panel>
      <Panel title="Security, Backup & PDF">
        <Input label="PDF Header" value={state.settings.pdfHeader} onChange={(v) => updateSetting('pdfHeader', v)} />
        <Input label="PDF Footer" value={state.settings.pdfFooter} onChange={(v) => updateSetting('pdfFooter', v)} />
        <Input label="New Password" type="password" value={password} onChange={setPassword} />
        <button className="btn-primary mt-3" onClick={changePassword}>Change Own Password</button>
        <div className="mt-5 flex flex-wrap gap-3">
          <button className="btn-secondary" onClick={backup}><Download size={17} /> Backup Export</button>
          <label className="btn-secondary cursor-pointer"><Upload size={17} /> Restore Backup<input className="hidden" type="file" accept=".json" onChange={restore} /></label>
        </div>
      </Panel>
      <Panel title="Audit Log">
        <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">{isMainAdmin(currentUser) ? 'All users (Main Admin).' : 'Your actions only.'}</p>
        <table className="table"><thead><tr><th>User</th><th>Action</th><th>Date/Time</th></tr></thead><tbody>{state.auditLogs.filter((log) => canViewAuditLog(log, currentUser)).map((log) => <tr key={log.id}><td>{log.user}</td><td>{log.action}</td><td>{new Date(log.at).toLocaleString()}</td></tr>)}</tbody></table>
      </Panel>
      {currentUser.role === 'Main Admin' && (
        <Panel title="Data cleanup (Main Admin)">
          <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">
            Use <b>Backup Export</b> above before clearing. On Attendance → Attendance Records, use <b>Bulk delete scope</b> to limit draft / full deletes to one substation or all you can access.
          </p>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn-secondary" onClick={restoreSampleBusinessData}>
              <RotateCcw size={17} /> Restore sample data (masters + employees)
            </button>
            <button
              type="button"
              className="btn-secondary border-red-300 text-red-800 hover:bg-red-50 dark:border-red-800 dark:text-red-200 dark:hover:bg-red-950/40"
              onClick={clearAllBusinessData}
            >
              <Trash2 size={17} /> Clear all (offices, masters, employees, attendance)
            </button>
          </div>
        </Panel>
      )}
    </div>
  );
}

function OvertimePrintTemplate({ id, statement, employee, state }) {
  if (!statement || !employee) return null;
  const monthLine = `${monthNames[statement.month]} ${statement.year}`;
  const totalH = sumOvertimeHours(statement.rows);
  const subDiv = subDivisionNameForSubstation(state, statement.substationId);
  const code = substationCodeLabel(state, statement.substationId);
  const rowsSorted = [...statement.rows].sort((a, b) => a.date.localeCompare(b.date));
  const reasonBlock =
    (statement.statementReason || '').trim() || rowsSorted.map((r) => r.reason).filter(Boolean).join(' ');

  return (
    <div id={id} className="print-overtime-wrapper text-slate-900">
      <div className="print-overtime-page">
        <div className="print-overtime-inner">
          <header className="print-ot-header">
            <div className="print-ot-company">MAHARASHTRA STATE ELECTRICITY DISTRIBUTION CO. LTD</div>
            <div className="print-ot-sub-line">
              {getName(state.substations, statement.substationId)}
              {code && code !== '-' ? ` (Code: ${code})` : ''}
            </div>
            <div className="print-ot-title">OVERTIME STATEMENT FOR THE MONTH OF {monthLine.toUpperCase()}</div>
            <div className="print-ot-meta">Sub Division: {subDiv}</div>
          </header>

          <div className="print-ot-operator-block">
            <table className="print-ot-info-table">
              <tbody>
                <tr>
                  <th>Name Of Operator</th>
                  <td>{employee.name}</td>
                  <th>CPF No.</th>
                  <td>{employee.cpf}</td>
                </tr>
                <tr>
                  <th>Designation</th>
                  <td>{employee.designation}</td>
                  <th>Weekly Off Day</th>
                  <td>{employee.weeklyOff}</td>
                </tr>
                <tr>
                  <th>Total Hrs.</th>
                  <td>{formatHoursDisplay(totalH)}</td>
                  <th>Reason (summary)</th>
                  <td>{reasonBlock || '—'}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <table className="print-ot-main-table">
            <thead>
              <tr>
                <th>Sr. No.</th>
                <th>Date Of Overtime</th>
                <th>From</th>
                <th>To</th>
                <th>Total Hrs.</th>
                <th>Sig. Of Operator</th>
              </tr>
            </thead>
            <tbody>
              {rowsSorted.length === 0 ? (
                <tr>
                  <td colSpan={6} className="print-ot-empty">
                    No overtime rows
                  </td>
                </tr>
              ) : (
                rowsSorted.map((r, i) => (
                  <tr key={r.id}>
                    <td>{i + 1}</td>
                    <td>{formatDisplayDate(r.date)}</td>
                    <td>{r.fromTime}</td>
                    <td>{r.toTime}</td>
                    <td>{formatHoursDisplay(r.totalHours)}</td>
                    <td className="print-ot-sig-cell" />
                  </tr>
                ))
              )}
            </tbody>
          </table>

          <div className="print-ot-total-line">Total Overtime Hrs.: {formatHoursDisplay(totalH)}</div>

          <div className="print-ot-reason-para">
            <span className="print-ot-reason-title">Reason: </span>
            {reasonBlock || '—'}
          </div>

          <div className="print-ot-signatures">
            <div className="print-ot-sig">
              <div className="print-ot-sig-line" />
              <div className="print-ot-sig-label">Operator</div>
            </div>
            <div className="print-ot-sig">
              <div className="print-ot-sig-line" />
              <div className="print-ot-sig-label">Substation Incharge</div>
            </div>
            <div className="print-ot-sig">
              <div className="print-ot-sig-line" />
              <div className="print-ot-sig-label">Dy. Engg</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

async function exportOvertimePdf(statement, state, printTargetId, currentUser) {
  if (!statement || !canAccessOvertimeStatement(statement, currentUser)) return alert('You cannot export this overtime statement.');
  const emp = state.employees.find((e) => e.id === statement.employeeId);
  if (!emp || !canAccessEmployee(emp, currentUser)) return alert('You cannot export this overtime statement.');
  const target = document.getElementById(printTargetId);
  if (!target) return alert('Print template not found.');
  const pageEl = target.querySelector('.print-overtime-page') || target;
  const html2canvas = (await import('html2canvas')).default;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const canvas = await html2canvas(pageEl, {
    scale: Math.max(3, window.devicePixelRatio || 1),
    backgroundColor: '#ffffff',
    useCORS: true,
    logging: false,
  });
  const imgData = canvas.toDataURL('image/png');
  const mLeft = 22.68;
  const mRight = 22.68;
  const mTop = 22.68;
  const mBottom = 34.02;
  const cW = pageWidth - mLeft - mRight;
  const cH = pageHeight - mTop - mBottom;
  let drawW = cW;
  let drawH = (canvas.height * cW) / canvas.width;
  if (drawH > cH) {
    drawH = cH;
    drawW = (canvas.width * cH) / canvas.height;
  }
  const x = mLeft + (cW - drawW) / 2;
  const y = mTop + (cH - drawH) / 2;
  doc.addImage(imgData, 'PNG', x, y, drawW, drawH, undefined, 'FAST');
  const fileName = `${toSlugPart(getName(state.substations, statement.substationId))}_${monthShortNames[statement.month]}_${statement.year}_Overtime_${toSlugPart(emp?.name || 'employee')}.pdf`;
  if (Capacitor.isNativePlatform()) await sharePdfNative(doc, fileName);
  else doc.save(fileName);
}

function exportOvertimeExcel(statement, state, employee, currentUser) {
  if (!statement || !canAccessOvertimeStatement(statement, currentUser)) return alert('You cannot export this overtime statement.');
  if (!employee || !canAccessEmployee(employee, currentUser)) return alert('You cannot export this overtime statement.');
  const body = [...statement.rows]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((r, i) => ({
      'Sr. No.': i + 1,
      'Date Of Overtime': formatDisplayDate(r.date),
      From: r.fromTime,
      To: r.toTime,
      'Total Hrs.': formatHoursDisplay(r.totalHours),
      Category: r.category,
      Reason: r.reason,
    }));
  const sheet = XLSX.utils.json_to_sheet(body.length ? body : [{ 'Sr. No.': '', 'Date Of Overtime': '', From: '', To: '', 'Total Hrs.': '', Category: '', Reason: '' }]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'Overtime');
  const fileName = `${toSlugPart(getName(state.substations, statement.substationId))}_${monthShortNames[statement.month]}_${statement.year}_Overtime_${toSlugPart(employee?.name || '')}.xlsx`;
  XLSX.writeFile(workbook, fileName);
}

async function exportAttendancePdf(record, state, printTargetId, currentUser) {
  if (!record || !canAccessAttendanceRecord(record, currentUser)) return alert('You cannot export this attendance record.');
  const target = document.getElementById(printTargetId);
  if (!target) return alert('Print template not found.');
  const pages = target.querySelectorAll('.print-page');
  if (!pages.length) return alert('Print pages not found.');
  const html2canvas = (await import('html2canvas')).default;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginLeft = 45.35;
  const marginRight = 22.68;
  const marginTop = 22.68;
  const marginBottom = 34.02;
  const contentW = pageWidth - marginLeft - marginRight;
  const contentH = pageHeight - marginTop - marginBottom;
  target.classList.add('pdf-export');
  try {
    for (let i = 0; i < pages.length; i += 1) {
      const el = pages[i];
      const canvas = await html2canvas(el, {
        scale: Math.max(3, window.devicePixelRatio || 1),
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
        width: el.scrollWidth,
        height: el.scrollHeight,
        windowWidth: PRINT_SHEET_WIDTH,
        scrollX: 0,
        scrollY: 0,
      });
      const imgData = canvas.toDataURL('image/png');
      const imgAspect = canvas.width / canvas.height;
      const slotAspect = contentW / contentH;
      let drawW, drawH;
      if (imgAspect > slotAspect) {
        drawW = contentW;
        drawH = contentW / imgAspect;
      } else {
        drawH = contentH;
        drawW = contentH * imgAspect;
      }
      const x = marginLeft + (contentW - drawW) / 2;
      const y = marginTop + (contentH - drawH) / 2;
      if (i > 0) doc.addPage('a4', 'landscape');
      doc.addImage(imgData, 'PNG', x, y, drawW, drawH, undefined, 'FAST');
    }
  } finally {
    target.classList.remove('pdf-export');
  }
  const substationName = getName(state.substations, record.substationId);
  const fileName = `${toSlugPart(substationName)}_${monthShortNames[record.month]}_${record.year}_Attendance_Shift_Chart.pdf`;
  if (Capacitor.isNativePlatform()) await sharePdfNative(doc, fileName);
  else doc.save(fileName);
}

async function sharePdfNative(doc, fileName) {
  const base64 = doc.output('datauristring').split(',')[1];
  const safePath = `exports/${fileName}`;
  const saved = await Filesystem.writeFile({
    path: safePath,
    data: base64,
    directory: Directory.Cache,
    recursive: true,
  });
  await Share.share({
    title: fileName,
    text: fileName,
    files: [saved.uri],
    dialogTitle: 'Share PDF',
  });
}

function exportAttendanceExcel(record, state, employees, currentUser) {
  if (!record || !canAccessAttendanceRecord(record, currentUser)) return alert('You cannot export this attendance record.');

  const XLS = XLSXStyle;
  const dayCount = daysInMonth(record.year, record.month);
  const nextMonth = (record.month + 1) % 12;
  const nextYear = record.month === 11 ? record.year + 1 : record.year;
  const advanceChart = generateShiftChart(employees, nextYear, nextMonth, record.shiftLogic, record.generalShiftEmployeeId);
  const advanceDayCount = daysInMonth(nextYear, nextMonth);
  const monthTitle = `${monthNames[record.month]} ${record.year}`;
  const substationName = getName(state.substations, record.substationId);
  const totalCols = dayCount + 4;

  const C = {
    darkBlue: 'FF1F4E79', lightBlue: 'FFBDD7EE', midBlue: 'FF2E75B6', white: 'FFFFFFFF',
    darkText: 'FF0F172A', headerBg: 'FF1F4E79', sectionBg: 'FF1F4E79',
    pGreen: 'FFC6EFCE', aRed: 'FFFCE4EC', woYellow: 'FFFFF3CD', leaveBlue: 'FFE8EAF6', dashGray: 'FFF1F5F9',
    shiftI: 'FFDBEAFE', shiftII: 'FFD1FAE5', shiftIII: 'FFFEF3C7', shiftG: 'FFE2E8F0', shiftWO: 'FFFFF3CD',
    borderColor: 'FF8EA9DB', certBg: 'FFF8FAFC',
  };

  const thinBorder = () => {
    const e = { style: 'thin', color: { rgb: C.borderColor } };
    return { top: e, bottom: e, left: e, right: e };
  };
  const mediumBorder = () => {
    const e = { style: 'medium', color: { rgb: C.borderColor } };
    return { top: e, bottom: e, left: e, right: e };
  };

  const S = {
    title: { font: { bold: true, sz: 14, color: { rgb: C.white } }, fill: { fgColor: { rgb: C.darkBlue } }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: mediumBorder() },
    substation: { font: { bold: true, sz: 12, color: { rgb: C.darkBlue } }, fill: { fgColor: { rgb: C.lightBlue } }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: mediumBorder() },
    sectionTitle: { font: { bold: true, sz: 12, color: { rgb: C.white } }, fill: { fgColor: { rgb: C.sectionBg } }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: mediumBorder() },
    tableHeader: { font: { bold: true, sz: 9, color: { rgb: C.white } }, fill: { fgColor: { rgb: C.headerBg } }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: thinBorder() },
    bodyCenter: { font: { sz: 9 }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: thinBorder() },
    bodyLeft: { font: { sz: 9 }, alignment: { horizontal: 'left', vertical: 'center', wrapText: true }, border: thinBorder() },
    bodyNumber: { font: { sz: 9 }, alignment: { horizontal: 'right', vertical: 'center' }, border: thinBorder(), numFmt: '0.00' },
    cert: { font: { italic: true, sz: 9, color: { rgb: 'FF475569' } }, fill: { fgColor: { rgb: C.certBg } }, alignment: { vertical: 'center', wrapText: true } },
    sigLabel: { font: { bold: true, sz: 9, color: { rgb: C.darkText } }, alignment: { horizontal: 'center', vertical: 'center' }, border: { top: { style: 'thin', color: { rgb: C.darkText } } } },
  };

  const attValueFill = (val) => {
    if (val === 'P' || val === 'OD') return { fgColor: { rgb: C.pGreen } };
    if (val === 'A') return { fgColor: { rgb: C.aRed } };
    if (val === 'W/O') return { fgColor: { rgb: C.woYellow } };
    if (val === 'CL' || val === 'EL' || val === 'HCL') return { fgColor: { rgb: C.leaveBlue } };
    if (val === '-') return { fgColor: { rgb: C.dashGray } };
    return undefined;
  };
  const shiftValueFill = (val) => {
    if (val === 'I') return { fgColor: { rgb: C.shiftI } };
    if (val === 'II') return { fgColor: { rgb: C.shiftII } };
    if (val === 'III') return { fgColor: { rgb: C.shiftIII } };
    if (val === 'G') return { fgColor: { rgb: C.shiftG } };
    if (val === 'W/O') return { fgColor: { rgb: C.shiftWO } };
    return undefined;
  };

  const cellRef = (r, c) => XLS.utils.encode_cell({ r, c });
  const setCell = (ws, r, c, val, style) => {
    const ref = cellRef(r, c);
    if (!ws[ref]) ws[ref] = {};
    ws[ref].v = val ?? '';
    ws[ref].t = typeof val === 'number' ? 'n' : 's';
    if (style) ws[ref].s = style;
  };
  const styleCell = (ws, r, c, style) => {
    const ref = cellRef(r, c);
    if (ws[ref]) ws[ref].s = { ...(ws[ref].s || {}), ...style };
  };
  const styleCellFill = (ws, r, c, fill) => {
    const ref = cellRef(r, c);
    if (ws[ref] && fill) ws[ref].s = { ...(ws[ref].s || {}), fill };
  };

  const makeDayHeaders = (yr, mi, dc) => Array.from({ length: dc }, (_, i) => `${String(i + 1).padStart(2, '0')}\n${dayName(yr, mi, i + 1).slice(0, 3).toUpperCase()}`);

  const aoa = [];
  const merges = [];
  const rowHeights = {};

  let r = 0;
  aoa.push(['MAHARASHTRA STATE ELECTRICITY DISTRIBUTION CO. LTD']);
  merges.push({ s: { r, c: 0 }, e: { r, c: totalCols - 1 } });
  rowHeights[r] = 28;
  r++;

  aoa.push([substationName]);
  merges.push({ s: { r, c: 0 }, e: { r, c: totalCols - 1 } });
  rowHeights[r] = 24;
  r++;

  aoa.push([`ATTENDANCE & DUTY CHART FOR THE MONTH OF ${monthTitle.toUpperCase()}`]);
  merges.push({ s: { r, c: 0 }, e: { r, c: totalCols - 1 } });
  rowHeights[r] = 24;
  r++;

  aoa.push([]);
  r++;

  const attHeaderRow = r;
  aoa.push(['Sr', 'Employee / CPF', 'Designation', ...makeDayHeaders(record.year, record.month, dayCount), 'Remarks']);
  rowHeights[r] = 32;
  r++;

  const attBodyStart = r;
  const attendanceRows = record.rows.map((row, index) => {
    const emp = employees.find((e) => e.id === row.employeeId);
    const isInactive = emp && emp.status !== 'Active';
    return [
      index + 1,
      `${emp?.name || ''}\nCPF- ${emp?.cpf || ''}`,
      emp?.designation || '',
      ...Array.from({ length: dayCount }, (_, i) => (isInactive ? '-' : row.cells[i + 1])),
      remarksFor(emp, row.cells, record.year, record.month),
    ];
  });
  attendanceRows.forEach((row) => { aoa.push(row); rowHeights[r] = 32; r++; });
  const attBodyEnd = r - 1;

  let shiftHeaderRow = -1, shiftBodyStart = -1, shiftBodyEnd = -1;
  let nightTitleRow = -1, nightHeaderRow = -1, nightBodyStart = -1, nightBodyEnd = -1;
  let advTitleRow = -1, advHeaderRow = -1, advBodyStart = -1, advBodyEnd = -1;

  if (record.employeeType === 'Operator') {
    aoa.push([]); r++;
    aoa.push([`SHIFT CHART FOR THE MONTH OF ${monthTitle.toUpperCase()}`]);
    merges.push({ s: { r, c: 0 }, e: { r, c: totalCols - 1 } });
    rowHeights[r] = 24;
    r++;

    shiftHeaderRow = r;
    aoa.push(['Sr', 'Employee / CPF', 'Designation', ...makeDayHeaders(record.year, record.month, dayCount)]);
    rowHeights[r] = 32;
    r++;

    shiftBodyStart = r;
    employees.forEach((emp, index) => {
      aoa.push([index + 1, `${emp.name}\nCPF- ${emp.cpf}`, emp.designation, ...Array.from({ length: dayCount }, (_, i) => record.shiftChart[emp.id]?.[i + 1] || '')]);
      rowHeights[r] = 32;
      r++;
    });
    shiftBodyEnd = r - 1;

    aoa.push([]); r++;
    nightTitleRow = r;
    aoa.push(['NIGHT SHIFT ALLOWANCE']);
    merges.push({ s: { r, c: 0 }, e: { r, c: totalCols - 1 } });
    rowHeights[r] = 24;
    r++;

    nightHeaderRow = r;
    aoa.push(['Sr', 'Employee Name', `No. of Night (${state.settings.nightShift})`, 'Rate', 'Amount']);
    rowHeights[r] = 28;
    r++;

    nightBodyStart = r;
    const nightRows = getNightAllowanceRows(record, employees, state.settings);
    nightRows.forEach((row) => { aoa.push([row.srNo, row.name, row.nightCount, row.rate, row.amount]); rowHeights[r] = 22; r++; });
    nightBodyEnd = r - 1;

    const totalAmount = nightRows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
    aoa.push(['', '', '', 'Total', totalAmount]);
    rowHeights[r] = 22;
    r++;
  }

  aoa.push([]); r++;
  const certRow = r;
  aoa.push(['Certificate: Certified that the above attendance and duty chart entries are verified and found correct.']);
  merges.push({ s: { r, c: 0 }, e: { r, c: totalCols - 1 } });
  r++;

  const remarkRow = r;
  aoa.push([`Remark: ${finalRemarkText(record, employees)}`]);
  merges.push({ s: { r, c: 0 }, e: { r, c: totalCols - 1 } });
  rowHeights[r] = 36;
  r++;

  aoa.push([]); r++;
  const sigRow = r;
  const sigLabels = state.settings.signatureLabels.slice(0, 4);
  aoa.push(sigLabels);
  r++;

  if (record.employeeType === 'Operator') {
    aoa.push([]); r++;
    advTitleRow = r;
    aoa.push([`ADVANCE SHIFT CHART FOR THE MONTH OF ${`${monthNames[nextMonth]} ${nextYear}`.toUpperCase()}`]);
    const advTotalCols = advanceDayCount + 3;
    merges.push({ s: { r, c: 0 }, e: { r, c: advTotalCols } });
    rowHeights[r] = 24;
    r++;

    advHeaderRow = r;
    aoa.push(['Sr', 'Employee / CPF', 'Designation', ...makeDayHeaders(nextYear, nextMonth, advanceDayCount)]);
    rowHeights[r] = 32;
    r++;

    advBodyStart = r;
    employees.forEach((emp, index) => {
      aoa.push([index + 1, `${emp.name}\nCPF- ${emp.cpf}`, emp.designation, ...Array.from({ length: advanceDayCount }, (_, i) => advanceChart[emp.id]?.[i + 1] || '')]);
      rowHeights[r] = 32;
      r++;
    });
    advBodyEnd = r - 1;
  }

  const sheet = XLS.utils.aoa_to_sheet(aoa);

  const maxDayCols = Math.max(dayCount, advanceDayCount || 0);
  sheet['!cols'] = [
    { wch: 4 },
    { wch: 26 },
    { wch: 16 },
    ...Array.from({ length: maxDayCols }, () => ({ wch: 5 })),
    { wch: 22 },
  ];
  sheet['!rows'] = Array.from({ length: aoa.length }, (_, i) => ({ hpt: rowHeights[i] || 18 }));
  sheet['!merges'] = merges;

  for (let c = 0; c < totalCols; c++) { styleCell(sheet, 0, c, S.title); }
  for (let c = 0; c < totalCols; c++) { styleCell(sheet, 1, c, S.substation); }
  for (let c = 0; c < totalCols; c++) { styleCell(sheet, 2, c, S.sectionTitle); }

  for (let c = 0; c < totalCols; c++) styleCell(sheet, attHeaderRow, c, S.tableHeader);
  for (let ri = attBodyStart; ri <= attBodyEnd; ri++) {
    styleCell(sheet, ri, 0, S.bodyCenter);
    styleCell(sheet, ri, 1, S.bodyLeft);
    styleCell(sheet, ri, 2, S.bodyCenter);
    for (let c = 3; c < 3 + dayCount; c++) {
      styleCell(sheet, ri, c, S.bodyCenter);
      const ref = cellRef(ri, c);
      if (sheet[ref]) { const fill = attValueFill(String(sheet[ref].v || '')); if (fill) styleCellFill(sheet, ri, c, fill); }
    }
    styleCell(sheet, ri, 3 + dayCount, S.bodyLeft);
  }

  if (record.employeeType === 'Operator') {
    for (let c = 0; c < totalCols; c++) styleCell(sheet, shiftHeaderRow - 1, c, S.sectionTitle);
    for (let c = 0; c < totalCols; c++) styleCell(sheet, shiftHeaderRow, c, S.tableHeader);
    for (let ri = shiftBodyStart; ri <= shiftBodyEnd; ri++) {
      styleCell(sheet, ri, 0, S.bodyCenter);
      styleCell(sheet, ri, 1, S.bodyLeft);
      styleCell(sheet, ri, 2, S.bodyCenter);
      for (let c = 3; c < 3 + dayCount; c++) {
        styleCell(sheet, ri, c, S.bodyCenter);
        const ref = cellRef(ri, c);
        if (sheet[ref]) { const fill = shiftValueFill(String(sheet[ref].v || '')); if (fill) styleCellFill(sheet, ri, c, fill); }
      }
    }

    for (let c = 0; c < totalCols; c++) styleCell(sheet, nightTitleRow, c, S.sectionTitle);
    for (let c = 0; c < 5; c++) styleCell(sheet, nightHeaderRow, c, S.tableHeader);
    for (let ri = nightBodyStart; ri <= nightBodyEnd; ri++) {
      styleCell(sheet, ri, 0, S.bodyCenter);
      styleCell(sheet, ri, 1, S.bodyLeft);
      styleCell(sheet, ri, 2, S.bodyCenter);
      styleCell(sheet, ri, 3, S.bodyNumber);
      styleCell(sheet, ri, 4, S.bodyNumber);
    }
    const nightTotalRow = nightBodyEnd + 1;
    styleCell(sheet, nightTotalRow, 3, { ...S.bodyNumber, font: { bold: true, sz: 9 } });
    styleCell(sheet, nightTotalRow, 4, { ...S.bodyNumber, font: { bold: true, sz: 9 } });

    for (let c = 0; c < totalCols; c++) styleCell(sheet, certRow, c, S.cert);
    for (let c = 0; c < totalCols; c++) styleCell(sheet, remarkRow, c, S.cert);

    const sigSpacing = Math.floor(totalCols / sigLabels.length);
    sigLabels.forEach((_, si) => {
      const sc = si * sigSpacing;
      styleCell(sheet, sigRow, sc, S.sigLabel);
    });

    if (advTitleRow >= 0) {
      const advTotalCols = advanceDayCount + 4;
      for (let c = 0; c < advTotalCols; c++) styleCell(sheet, advTitleRow, c, S.sectionTitle);
      for (let c = 0; c < advTotalCols; c++) styleCell(sheet, advHeaderRow, c, S.tableHeader);
      for (let ri = advBodyStart; ri <= advBodyEnd; ri++) {
        styleCell(sheet, ri, 0, S.bodyCenter);
        styleCell(sheet, ri, 1, S.bodyLeft);
        styleCell(sheet, ri, 2, S.bodyCenter);
        for (let c = 3; c < 3 + advanceDayCount; c++) {
          styleCell(sheet, ri, c, S.bodyCenter);
          const ref = cellRef(ri, c);
          if (sheet[ref]) { const fill = shiftValueFill(String(sheet[ref].v || '')); if (fill) styleCellFill(sheet, ri, c, fill); }
        }
      }
    }
  } else {
    for (let c = 0; c < totalCols; c++) styleCell(sheet, certRow, c, S.cert);
    for (let c = 0; c < totalCols; c++) styleCell(sheet, remarkRow, c, S.cert);
    const sigSpacing = Math.floor(totalCols / sigLabels.length);
    sigLabels.forEach((_, si) => {
      const sc = si * sigSpacing;
      styleCell(sheet, sigRow, sc, S.sigLabel);
    });
  }

  sheet['!freeze'] = { xSplit: 3, ySplit: 5, topLeftCell: 'D6', state: 'frozen' };
  sheet['!margins'] = { left: 0.6, right: 0.3, top: 0.3, bottom: 0.5, header: 0.2, footer: 0.2 };
  sheet['!pageSetup'] = { paperSize: 9, orientation: 'landscape', fitToWidth: 1, fitToHeight: 0, horizontalCentered: true };

  const workbook = XLS.utils.book_new();
  XLS.utils.book_append_sheet(workbook, sheet, 'Attendance_Shift_Report');
  const fileName = `${toSlugPart(substationName)}_${monthShortNames[record.month]}_${record.year}_Attendance_Shift_Chart.xlsx`;
  XLS.writeFile(workbook, fileName);
}

function exportEmployeesExcel(employees, state) {
  const rows = employees.map((emp, idx) => ({ 'Sr. No.': idx + 1, 'Employee Name': emp.name, 'CPF No.': emp.cpf, 'Employee Type': emp.employeeType, Designation: emp.designation, Office: getName(state.offices, emp.officeId), Substation: getName(state.substations, emp.substationId), 'Weekly Off': emp.weeklyOff, Service: serviceText(emp.joiningDate), Status: emp.status }));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), 'Employees');
  XLSX.writeFile(workbook, 'employees.xlsx');
}

function downloadBlob(blob, fileName) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(link.href);
}

function shiftClass(value) {
  return { I: 'shift-a', A: 'shift-a', II: 'shift-b', B: 'shift-b', III: 'shift-c', C: 'shift-c', G: 'shift-g', 'W/O': 'shift-wo' }[value] || '';
}

function cellClass(value) {
  return `cell-${value?.replace('/', '').replace('-', 'dash')}`;
}

function Panel({ title, children }) {
  return (
    <section className="animate-fade-in rounded-2xl border border-slate-100 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <h2 className="mb-5 flex items-center gap-3 text-base font-bold text-slate-900 dark:text-white">
        <span className="h-6 w-1.5 rounded-full bg-[var(--theme)]" />
        {title}
      </h2>
      {children}
    </section>
  );
}

function Empty({ text }) {
  return (
    <div className="rounded-2xl border-2 border-dashed border-slate-200 p-12 text-center dark:border-slate-700">
      <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-xl bg-slate-100 dark:bg-slate-800">
        <Search className="text-slate-400" size={20} />
      </div>
      <p className="text-sm font-medium text-slate-500 dark:text-slate-400">{text}</p>
    </div>
  );
}

function Input({ label, value, onChange, type = 'text' }) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      <input className="input" type={type} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function Select({ label, value, onChange, options }) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      <span className="relative block">
        <select className="input appearance-none pr-9" value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3 top-3 text-slate-400" size={16} />
      </span>
    </label>
  );
}

function StatusPill({ status }) {
  const cls = {
    Draft: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
    Submitted: 'bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-400',
    Approved: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400',
    Rejected: 'bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-400',
  }[status] || 'bg-slate-100';
  return <span className={`inline-flex items-center rounded-lg px-2.5 py-1 text-xs font-semibold ${cls}`}>{status}</span>;
}

