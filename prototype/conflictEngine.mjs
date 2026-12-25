/**
 * Engine phát hiện chồng chéo & cập rập cho Kế hoạch Công tác UED.
 * Dùng chung cho Backend API, kiểm thử tự động và xem trước khi nhập form.
 */

export function datesOverlap(aStart, aEnd, bStart, bEnd) {
  if (!aStart || !aEnd || !bStart || !bEnd) return false;
  return aStart <= bEnd && bStart <= aEnd;
}

function diffDays(fromIso, toIso) {
  const from = Date.parse(`${fromIso}T00:00:00Z`);
  const to = Date.parse(`${toIso}T00:00:00Z`);
  if (Number.isNaN(from) || Number.isNaN(to)) return null;
  return Math.round((to - from) / 86_400_000);
}

function formatDateVi(iso) {
  if (!iso || typeof iso !== 'string') return '';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function getInvolvedUnits(item) {
  const set = new Set();
  if (item.leadUnitId) set.add(item.leadUnitId);
  if (Array.isArray(item.coordinatingUnitIds)) {
    for (const id of item.coordinatingUnitIds) {
      if (id) set.add(id);
    }
  }
  return Array.from(set);
}

/**
 * Phân tích 4 quy tắc cảnh báo:
 * 1. HOLIDAY_CONFLICT   (HIGH)   : Công việc giao với ngày nghỉ lễ/Tết (đặc biệt 27/7 & 24/11).
 * 2. UNIT_OVERLAP       (MEDIUM) : Cùng đơn vị chủ trì/phối hợp có >= 2 việc chưa hoàn thành giao ngày.
 * 3. SCHOOL_CONGESTION  (MEDIUM) : >= 2 việc cấp Trường giao ngày, hoặc >= 3 việc cấp Trường cùng tuần.
 * 4. SHORT_LEAD_TIME    (LOW)    : Việc ưu tiên HIGH, chưa hoàn thành, còn < 7 ngày đến ngày bắt đầu.
 */
export function analyzeConflicts(items, holidays, options = {}) {
  const conflicts = [];
  const activeItems = (items || []).filter((item) => item.status !== 'COMPLETED');
  const unitNameById = options.unitMap || new Map();
  const refDate = options.referenceDate || new Date().toISOString().slice(0, 10);

  // Rule 1: Trùng ngày nghỉ lễ / Tết
  for (const item of activeItems) {
    for (const h of holidays || []) {
      if (datesOverlap(item.startDate, item.endDate, h.startDate, h.endDate)) {
        const newTag = h.isNew2027 ? ' (quy định nghỉ lễ mới 2027)' : '';
        conflicts.push({
          id: `holiday:${item.id}:${h.id}`,
          type: 'HOLIDAY_CONFLICT',
          severity: 'HIGH',
          weekNumber: item.weekNumber,
          itemIds: [item.id],
          holidayId: h.id,
          title: `Trùng ngày nghỉ lễ: ${h.name}`,
          message: `"${item.title}" (${formatDateVi(item.startDate)} – ${formatDateVi(item.endDate)}) giao với dịp ${h.name} (${h.displayDate})${newTag}.`,
        });
      }
    }
  }

  // Rule 2 & 3a: Giao ngày giữa các cặp công việc
  const schoolWeekCounts = new Map();
  for (const item of activeItems) {
    if (item.scope === 'SCHOOL') {
      const list = schoolWeekCounts.get(item.weekNumber) || [];
      list.push(item);
      schoolWeekCounts.set(item.weekNumber, list);
    }
  }

  const schoolOverlapPairs = new Set();
  for (let i = 0; i < activeItems.length; i += 1) {
    for (let j = i + 1; j < activeItems.length; j += 1) {
      const a = activeItems[i];
      const b = activeItems[j];
      if (!datesOverlap(a.startDate, a.endDate, b.startDate, b.endDate)) continue;

      const unitsA = new Set(getInvolvedUnits(a));
      const sharedUnits = getInvolvedUnits(b).filter((u) => unitsA.has(u));
      if (sharedUnits.length > 0) {
        const names = sharedUnits.map((id) => unitNameById.get(id) || id).join(', ');
        conflicts.push({
          id: `unit:${a.id}:${b.id}`,
          type: 'UNIT_OVERLAP',
          severity: 'MEDIUM',
          weekNumber: Math.min(a.weekNumber || 99, b.weekNumber || 99),
          itemIds: [a.id, b.id],
          unitIds: sharedUnits,
          title: `Trùng lịch đơn vị: ${names}`,
          message: `Đơn vị ${names} đồng thời tham gia "${a.title}" và "${b.title}" trong khoảng ngày giao nhau.`,
        });
      }

      if (a.scope === 'SCHOOL' && b.scope === 'SCHOOL') {
        const pairKey = [a.id, b.id].sort().join(':');
        if (!schoolOverlapPairs.has(pairKey)) {
          schoolOverlapPairs.add(pairKey);
          conflicts.push({
            id: `school-overlap:${pairKey}`,
            type: 'SCHOOL_CONGESTION',
            severity: 'MEDIUM',
            weekNumber: Math.min(a.weekNumber || 99, b.weekNumber || 99),
            itemIds: [a.id, b.id],
            title: 'Dày sự kiện cấp Trường (trùng ngày)',
            message: `Hai trọng tâm cấp Trường "${a.title}" và "${b.title}" diễn ra giao ngày nhau — cần rà soát điều phối.`,
          });
        }
      }
    }
  }

  // Rule 3b: >= 3 sự kiện cấp Trường trong cùng 1 tuần
  for (const [weekNumber, list] of schoolWeekCounts.entries()) {
    if (list.length >= 3) {
      conflicts.push({
        id: `school-week:${weekNumber}`,
        type: 'SCHOOL_CONGESTION',
        severity: 'MEDIUM',
        weekNumber,
        itemIds: list.map((x) => x.id),
        title: `Dày sự kiện cấp Trường (Tuần ${String(weekNumber).padStart(2, '0')})`,
        message: `Có ${list.length} công tác cấp Trường trong cùng Tuần ${String(weekNumber).padStart(2, '0')}.`,
      });
    }
  }

  // Rule 4: Cập rập (< 7 ngày đối với việc ưu tiên HIGH)
  for (const item of activeItems) {
    if (item.priority !== 'HIGH') continue;
    const days = diffDays(refDate, item.startDate);
    if (days !== null && days >= 0 && days < 7) {
      conflicts.push({
        id: `lead:${item.id}`,
        type: 'SHORT_LEAD_TIME',
        severity: 'LOW',
        weekNumber: item.weekNumber,
        itemIds: [item.id],
        title: 'Cảnh báo cập rập (< 7 ngày)',
        message: `"${item.title}" mức ưu tiên CAO chỉ còn ${days} ngày đến ngày bắt đầu (${formatDateVi(item.startDate)}).`,
      });
    }
  }

  const severityRank = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  conflicts.sort((a, b) => {
    const rankDiff = (severityRank[a.severity] ?? 9) - (severityRank[b.severity] ?? 9);
    if (rankDiff !== 0) return rankDiff;
    return (a.weekNumber || 99) - (b.weekNumber || 99);
  });

  return conflicts;
}
