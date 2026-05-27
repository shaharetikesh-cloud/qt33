import { weekDays, attendanceValues, defaultRemarkText } from './constants';

export const makeId = (prefix) => `${prefix}-${crypto.randomUUID ? crypto.randomUUID() : Date.now()}`;
export const daysInMonth = (year, monthIndex) => new Date(year, monthIndex + 1, 0).getDate();
export const dateKey = (year, monthIndex, day) => `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
export const dayName = (year, monthIndex, day) => weekDays[new Date(year, monthIndex, day).getDay()];
export const isBeforeJoining = (employee, year, monthIndex, day) => employee.joiningDate && new Date(year, monthIndex, day) < new Date(employee.joiningDate);

export const serviceText = (joiningDate) => {
  if (!joiningDate) return '-';
  const start = new Date(joiningDate);
  const now = new Date();
  let months = (now.getFullYear() - start.getFullYear()) * 12 + now.getMonth() - start.getMonth();
  if (now.getDate() < start.getDate()) months -= 1;
  return `${Math.max(0, Math.floor(months / 12))} Years ${Math.max(0, months % 12)} Months`;
};

export const getName = (items, id) => items.find((item) => item.id === id)?.name || '-';
export const toSlugPart = (text) => (text || '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

export const shiftPatternForLogic = (logic) => {
  if (logic === 'alphabet') return ['B', 'C', 'A'];
  if (logic === 'weekly') return ['A', 'B', 'C'];
  return ['II', 'III', 'I'];
};

export function dutyShiftForDay(weeklyOff, logic, year, monthIndex, day) {
  const offIndex = weekDays.indexOf(weeklyOff);
  const dayIndex = new Date(year, monthIndex, day).getDay();
  if (offIndex === -1 || dayIndex === offIndex) return 'W/O';
  const delta = (dayIndex - offIndex + 7) % 7;
  const pattern = shiftPatternForLogic(logic);
  return pattern[(delta - 1) % pattern.length];
}

export function isNightShiftValue(value, setting) {
  if (!value) return false;
  if (setting === 'I+III') return value === 'I' || value === 'III';
  if (setting === 'A+C') return value === 'A' || value === 'C';
  return value === setting;
}

export function nightShiftCount(shiftRow, setting) {
  return Object.values(shiftRow || {}).filter((value) => isNightShiftValue(value, setting)).length;
}

const remarkIgnoredValues = ['P', 'W/O', 'H', 'OD', '-'];

export function formatDateDash(year, monthIndex, day) {
  return `${String(day).padStart(2, '0')}-${String(monthIndex + 1).padStart(2, '0')}-${year}`;
}

export function leaveRemarkLabel(value) {
  if (value === 'A') return 'ABSENT';
  if (value === 'CL') return 'CL';
  if (value === 'EL') return 'EL';
  if (value === 'HCL') return 'HCL';
  if (!remarkIgnoredValues.includes(value)) return 'OTHER';
  return '';
}

export function autoLeaveRemarksForEmployee(employee, cells, year, monthIndex) {
  const lines = [];
  let active = null;
  const flush = () => {
    if (!active) return;
    const days = active.end - active.start + 1;
    const startDate = formatDateDash(year, monthIndex, active.start);
    const endDate = formatDateDash(year, monthIndex, active.end);
    if (active.type === 'ABSENT') {
      lines.push(
        days === 1
          ? `Shri. ${employee.name} was absent on ${startDate} for 1 day.`
          : `Shri. ${employee.name} was absent from ${startDate} to ${endDate} for ${days} days.`,
      );
    } else {
      const label = active.type === 'OTHER' ? 'Other Leave' : active.type;
      lines.push(
        days === 1
          ? `Shri. ${employee.name} availed ${label} on ${startDate} for 1 day.`
          : `Shri. ${employee.name} availed ${label} from ${startDate} to ${endDate} for ${days} days.`,
      );
    }
    active = null;
  };
  const totalDays = Object.keys(cells).length;
  for (let day = 1; day <= totalDays; day += 1) {
    const type = leaveRemarkLabel(cells[day]);
    if (!type) {
      flush();
      continue;
    }
    if (active && active.type === type && day === active.end + 1) {
      active.end = day;
    } else {
      flush();
      active = { type, start: day, end: day };
    }
  }
  flush();
  return lines;
}

export function buildAutoLeaveRemarks(record, employees) {
  return record.rows.flatMap((row) => {
    const employee = employees.find((emp) => emp.id === row.employeeId);
    if (!employee) return [];
    return autoLeaveRemarksForEmployee(employee, row.cells, record.year, record.month);
  });
}

export function getNightAllowanceRows(record, employees, settings) {
  const overrides = record.nightAllowanceOverrides || {};
  return employees.map((employee, index) => {
    const key = employee.id;
    const autoNight = nightShiftCount(record.shiftChart[employee.id], settings.nightShift);
    const manualNight = overrides[key]?.nightCount;
    const manualRate = overrides[key]?.rate;
    const nightCount = manualNight ?? autoNight;
    const rate = manualRate ?? Number(settings.nightRate);
    return { key, srNo: index + 1, name: employee.name, nightCount, rate, amount: Number(nightCount) * Number(rate), autoNight };
  });
}

export async function sha256(text) {
  const bytes = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function isMainAdmin(user) {
  return user?.role === 'Main Admin';
}

export function canAccessMasterRecord(record, currentUser) {
  if (!record || !currentUser) return false;
  if (isMainAdmin(currentUser)) return true;
  return record.createdByUserId === currentUser.id;
}

export function canAccessEmployee(employee, currentUser) {
  if (!employee || !currentUser) return false;
  if (isMainAdmin(currentUser)) return true;
  return employee.createdByUserId === currentUser.id;
}

export function canAccessAttendanceRecord(record, currentUser) {
  if (!record || !currentUser) return false;
  if (isMainAdmin(currentUser)) return true;
  return record.createdByUserId === currentUser.id;
}

export function canAccessOvertimeStatement(statement, currentUser) {
  if (!statement || !currentUser) return false;
  if (isMainAdmin(currentUser)) return true;
  return statement.createdByUserId === currentUser.id;
}

export function canViewAuditLog(log, currentUser) {
  if (!log || !currentUser) return false;
  if (isMainAdmin(currentUser)) return true;
  return log.userId === currentUser.id;
}

export function filteredMastersForUser(state, currentUser) {
  if (isMainAdmin(currentUser)) {
    return {
      offices: state.offices,
      divisions: state.divisions,
      subdivisions: state.subdivisions,
      sections: state.sections,
      substations: state.substations,
    };
  }
  return {
    offices: state.offices.filter((x) => canAccessMasterRecord(x, currentUser)),
    divisions: state.divisions.filter((x) => canAccessMasterRecord(x, currentUser)),
    subdivisions: state.subdivisions.filter((x) => canAccessMasterRecord(x, currentUser)),
    sections: state.sections.filter((x) => canAccessMasterRecord(x, currentUser)),
    substations: state.substations.filter((x) => canAccessMasterRecord(x, currentUser)),
  };
}

export function parseTimeToMinutes(t) {
  if (!t || typeof t !== 'string') return NaN;
  const parts = t.trim().split(':');
  const h = Number(parts[0]);
  const m = Number(parts[1] ?? 0);
  if (Number.isNaN(h) || Number.isNaN(m)) return NaN;
  return h * 60 + m;
}

export function hoursBetweenDecimal(fromTime, toTime) {
  const a = parseTimeToMinutes(fromTime);
  const b = parseTimeToMinutes(toTime);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  let diff = b - a;
  if (diff <= 0) diff += 24 * 60;
  return Math.round((diff / 60) * 1000) / 1000;
}

export function formatHoursDisplay(hours) {
  if (hours == null || Number.isNaN(Number(hours))) return '0 Hrs.';
  const rounded = Math.round(Number(hours) * 100) / 100;
  if (rounded === Math.floor(rounded)) return `${Math.floor(rounded)} Hrs.`;
  return `${rounded} Hrs.`;
}

export function formatDisplayDate(isoDate) {
  if (!isoDate) return '-';
  const p = isoDate.split('-');
  if (p.length !== 3) return isoDate;
  const [y, m, d] = p;
  return `${d}-${m}-${y}`;
}

export function attendanceWorkedCodes(cell) {
  return cell === 'P' || cell === 'OD';
}

export function subDivisionNameForSubstation(state, substationId) {
  const sub = state.substations.find((s) => s.id === substationId);
  if (!sub) return '-';
  const section = state.sections.find((s) => s.id === sub.sectionId);
  const subdivision = section ? state.subdivisions.find((s) => s.id === section.subdivisionId) : null;
  return subdivision?.name || '-';
}

export function substationCodeLabel(state, substationId) {
  const sub = state.substations.find((s) => s.id === substationId);
  if (!sub) return '-';
  if (sub.contact && String(sub.contact).trim()) return String(sub.contact).trim();
  return (sub.id || '').split('-').pop()?.slice(0, 10).toUpperCase() || '-';
}

export function sumOvertimeHours(rows) {
  return rows.reduce((acc, r) => acc + (Number(r.totalHours) || 0), 0);
}

export function findDuplicateOvertimeDates(rows) {
  const seen = new Set();
  const dups = [];
  for (const r of rows) {
    if (!r.date) continue;
    if (seen.has(r.date)) dups.push(r.date);
    seen.add(r.date);
  }
  return [...new Set(dups)];
}

export function buildOvertimeSuggestions(state, currentUser, employeeId, substationId, year, monthIndex, existingDateKeys) {
  const employee = state.employees.find((e) => e.id === employeeId);
  if (!employee || !canAccessEmployee(employee, currentUser)) return [];
  const existing = existingDateKeys instanceof Set ? existingDateKeys : new Set(existingDateKeys || []);
  const defaultFrom = '09:00';
  const defaultTo = '17:00';
  const byDate = new Map();

  const pushSuggestion = (day, category, reason) => {
    const dk = dateKey(year, monthIndex, day);
    if (existing.has(dk)) return;
    const fromT = defaultFrom;
    const toT = defaultTo;
    const th = hoursBetweenDecimal(fromT, toT);
    if (byDate.has(dk)) {
      const cur = byDate.get(dk);
      cur.reason = [cur.reason, reason].filter(Boolean).join(' ');
      if (!cur.category.includes(category)) cur.category = `${cur.category}; ${category}`;
      cur.totalHours = hoursBetweenDecimal(cur.fromTime, cur.toTime);
    } else {
      byDate.set(dk, {
        id: makeId('ot-sug'),
        date: dk,
        fromTime: fromT,
        toTime: toT,
        totalHours: th,
        reason,
        category,
        source: 'auto',
      });
    }
  };

  const monthRecords = state.attendanceMonths.filter(
    (m) =>
      canAccessAttendanceRecord(m, currentUser) &&
      m.year === year &&
      m.month === monthIndex &&
      m.substationId === substationId &&
      m.rows.some((r) => r.employeeId === employeeId),
  );

  for (const record of monthRecords) {
    const row = record.rows.find((r) => r.employeeId === employeeId);
    if (!row) continue;
    const dc = daysInMonth(year, monthIndex);
    for (let day = 1; day <= dc; day += 1) {
      const cell = row.cells[day];
      const dow = dayName(year, monthIndex, day);
      if (dow === employee.weeklyOff && attendanceWorkedCodes(cell)) {
        pushSuggestion(day, 'Weekly Off OT', `Duty recorded (${cell}) on weekly off day (${employee.weeklyOff}).`);
      }
      if (record.employeeType === 'Operator' && record.shiftChart?.[employeeId]?.[day] === 'W/O' && attendanceWorkedCodes(cell)) {
        pushSuggestion(day, 'Shift / attendance mismatch', `Shift chart shows W/O but attendance is ${cell}.`);
      }
    }
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function isOutsourcingOperator(employee) {
  if (!employee) return false;
  const fields = [
    employee.employeeType,
    employee.type,
    employee.designation,
    employee.category,
  ].filter(Boolean).map((v) => String(v).toLowerCase().replace(/[^a-z0-9]/g, ''));

  return fields.some((v) =>
    v.includes('osopt') ||
    v.includes('outsourcingoperator') ||
    v.includes('outsourcedoperator') ||
    v.includes('outsourcingopt') ||
    v === 'outsourcing'
  );
}

export function generateAttendanceCells(employee, year, monthIndex, defaultValue) {
  const outsourcing = isOutsourcingOperator(employee);
  const cells = {};
  for (let day = 1; day <= daysInMonth(year, monthIndex); day += 1) {
    if (isBeforeJoining(employee, year, monthIndex, day)) cells[day] = '-';
    else if (outsourcing) cells[day] = '-';
    else if (employee.weeklyOff === dayName(year, monthIndex, day)) cells[day] = 'W/O';
    else cells[day] = defaultValue;
  }
  return cells;
}

export function generateShiftChart(employees, year, monthIndex, logic, generalShiftEmployeeId = '') {
  const shiftMap = shiftPatternForLogic(logic);
  const chart = {};
  const sorted = [...employees].sort((a, b) => Number(a?.srNo || 0) - Number(b?.srNo || 0));
  const selectedGeneral = generalShiftEmployeeId ? sorted.find((e) => e.id === generalShiftEmployeeId) : null;
  const active = selectedGeneral
    ? [...sorted.filter((e) => e.id !== selectedGeneral.id).slice(0, 3), selectedGeneral]
    : sorted.slice(0, 4);
  const rotating = active.slice(0, 3);
  const general = active[3];
  const dc = daysInMonth(year, monthIndex);

  if (logic === 'weekly') {
    const base = ['A', 'B', 'C'];
    const isWeeklyOffDay = (employee, day) => weekDays.indexOf(employee.weeklyOff) === new Date(year, monthIndex, day).getDay();
    const cycleIndexForDay = (employee, day) => {
      let completedCycles = 0;
      for (let current = 1; current < day; current += 1) {
        if (isWeeklyOffDay(employee, current)) completedCycles += 1;
      }
      return completedCycles % 3;
    };
    const shiftForRotating = (employee, rotIdx, day) => {
      const cycleIdx = cycleIndexForDay(employee, day);
      return base[(cycleIdx + rotIdx) % 3];
    };

    active.forEach((employee) => {
      chart[employee.id] = {};
      for (let day = 1; day <= dc; day += 1) {
        const idx = rotating.findIndex((emp) => emp.id === employee.id);
        if (idx >= 0) {
          if (isWeeklyOffDay(employee, day)) chart[employee.id][day] = 'W/O';
          else chart[employee.id][day] = shiftForRotating(employee, idx, day);
        }
      }
    });
    if (general) {
      for (let day = 1; day <= dc; day += 1) {
        if (isWeeklyOffDay(general, day)) {
          chart[general.id][day] = 'W/O';
          continue;
        }
        const offOperator = rotating.find((emp) => isWeeklyOffDay(emp, day));
        if (offOperator) {
          const offIdx = rotating.findIndex((emp) => emp.id === offOperator.id);
          chart[general.id][day] = shiftForRotating(offOperator, offIdx, day);
        } else {
          chart[general.id][day] = 'G';
        }
      }
    }
    return chart;
  }

  active.forEach((employee) => {
    chart[employee.id] = {};
    for (let day = 1; day <= dc; day += 1) {
      const idx = rotating.findIndex((emp) => emp.id === employee.id);
      chart[employee.id][day] = idx >= 0 ? dutyShiftForDay(employee.weeklyOff, logic, year, monthIndex, day) : 'G';
    }
  });
  if (general) {
    for (let day = 1; day <= dc; day += 1) {
      if (dutyShiftForDay(general.weeklyOff, logic, year, monthIndex, day) === 'W/O') {
        chart[general.id][day] = 'W/O';
        continue;
      }
      const offOperator = rotating.find((emp) => dutyShiftForDay(emp.weeklyOff, logic, year, monthIndex, day) === 'W/O');
      if (offOperator) {
        const offIdx = rotating.findIndex((emp) => emp.id === offOperator.id);
        chart[general.id][day] = shiftMap[offIdx % shiftMap.length];
      } else {
        chart[general.id][day] = 'G';
      }
    }
  }
  return chart;
}

export function attendanceTotals(cells) {
  return Object.values(cells).reduce(
    (total, value) => {
      if (value === 'P' || value === 'OD') total.present += 1;
      else if (value === 'A') total.absent += 1;
      else if (value === 'CL') total.cl += 1;
      else if (value === 'EL') total.el += 1;
      else if (value === 'HCL') total.hcl += 1;
      else if (!['-', 'W/O', 'H'].includes(value)) total.other += 1;
      return total;
    },
    { present: 0, absent: 0, cl: 0, el: 0, hcl: 0, other: 0 },
  );
}

export function remarksFor(employee, cells, year, monthIndex) {
  return autoLeaveRemarksForEmployee(employee, cells, year, monthIndex).join(' ');
}

export function finalRemarkText(record, employees) {
  const manual = (record.remark || '').trim();
  const autoLines = buildAutoLeaveRemarks(record, employees);
  const lines = [defaultRemarkText];
  if (autoLines.length > 0) lines.push(...autoLines);
  if (manual && manual !== defaultRemarkText) lines.push(manual);
  return lines.join('\n');
}

export function printSampleRemarkBody(record, employees) {
  const autoLines = buildAutoLeaveRemarks(record, employees);
  const manual = (record.remark || '').trim();
  const extraManual = manual && manual !== defaultRemarkText ? manual : '';
  return [...autoLines, extraManual].filter(Boolean).join(' ');
}

export function migrateOwnershipState(parsed) {
  const users = parsed.users || [];
  const mainAdmin = users.find((u) => u.role === 'Main Admin');
  const fallbackOwner = mainAdmin?.id || users[0]?.id || null;
  const emailToId = Object.fromEntries(users.map((u) => [(u.email || '').toLowerCase(), u.id]));

  parsed.offices = (parsed.offices || []).map((row) => ({ ...row, createdByUserId: row.createdByUserId ?? fallbackOwner }));
  parsed.divisions = (parsed.divisions || []).map((row) => ({ ...row, createdByUserId: row.createdByUserId ?? fallbackOwner }));
  parsed.subdivisions = (parsed.subdivisions || []).map((row) => ({ ...row, createdByUserId: row.createdByUserId ?? fallbackOwner }));
  parsed.sections = (parsed.sections || []).map((row) => ({ ...row, createdByUserId: row.createdByUserId ?? fallbackOwner }));
  parsed.substations = (parsed.substations || []).map((row) => ({ ...row, createdByUserId: row.createdByUserId ?? fallbackOwner }));

  parsed.employees = (parsed.employees || []).map((e) => ({
    ...e,
    createdByUserId: e.createdByUserId ?? fallbackOwner,
  }));
  parsed.attendanceMonths = (parsed.attendanceMonths || []).map((r) => ({
    ...r,
    createdByUserId: r.createdByUserId ?? fallbackOwner,
  }));
  parsed.overtimeStatements = (parsed.overtimeStatements || []).map((o) => ({
    ...o,
    createdByUserId: o.createdByUserId ?? fallbackOwner,
  }));
  parsed.auditLogs = (parsed.auditLogs || []).map((log) => ({
    ...log,
    userId: log.userId ?? emailToId[(log.user || '').toLowerCase()] ?? fallbackOwner,
  }));
  return parsed;
}
