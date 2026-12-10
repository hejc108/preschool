import {
  WeeklyMenu,
  DayOfWeek,
  MealCategory,
  MenuCycleConfig,
  MenuCalendarAssignment,
  MonthWeekInfo,
  MonthSchoolDayInfo,
  MenuCycleResolution,
  MenuWeek5Fallback,
} from '../types/schema';

export const MEAL_TYPE_ORDER: Record<MealCategory, number> = {
  BREAKFAST: 1,
  LUNCH_MAIN: 2,
  LUNCH_SOUP: 3,
  DESSERT: 4,
  AFTERNOON_SNACK: 5,
};

export function normalizeWeek5Fallback(val: unknown): MenuWeek5Fallback {
  const n = Number(val);
  if (n === 2 || n === 3 || n === 4) return n;
  return 1;
}

export const DEFAULT_MENU_CYCLE_CONFIG: MenuCycleConfig = {
  id: 'default',
  cycle_mode: 'AUTO_ROTATE_4',
  week_5_fallback: 1,
};

const WEEKDAY_TO_ENUM: Record<number, DayOfWeek> = {
  1: 'MONDAY',
  2: 'TUESDAY',
  3: 'WEDNESDAY',
  4: 'THURSDAY',
  5: 'FRIDAY',
};

const WEEKDAY_VI_FULL: Record<number, string> = {
  1: 'Thứ Hai',
  2: 'Thứ Ba',
  3: 'Thứ Tư',
  4: 'Thứ Năm',
  5: 'Thứ Sáu',
};

const WEEKDAY_VI_NUMERIC: Record<number, string> = {
  1: 'Thứ 2',
  2: 'Thứ 3',
  3: 'Thứ 4',
  4: 'Thứ 5',
  5: 'Thứ 6',
};

const WEEKDAY_VI_SHORT: Record<number, string> = {
  1: 'T2',
  2: 'T3',
  3: 'T4',
  4: 'T5',
  5: 'T6',
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export interface VietnamDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  weekday: number; // 0=Sun..6=Sat
  dateString: string; // YYYY-MM-DD
}

/**
 * Extracts calendar parts in Asia/Ho_Chi_Minh timezone (or parses an explicit YYYY-MM-DD string cleanly).
 */
export function getVietnamDateParts(dateInput?: Date | string | null): VietnamDateParts {
  if (typeof dateInput === 'string') {
    const trimmed = dateInput.trim();
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (match) {
      const year = parseInt(match[1], 10);
      const month = parseInt(match[2], 10);
      const day = parseInt(match[3], 10);
      const utcDate = new Date(Date.UTC(year, month - 1, day));
      return {
        year,
        month,
        day,
        weekday: utcDate.getUTCDay(),
        dateString: `${year}-${pad2(month)}-${pad2(day)}`,
      };
    }
  }

  const dateObj =
    dateInput instanceof Date
      ? dateInput
      : typeof dateInput === 'string' && dateInput.trim()
      ? new Date(dateInput)
      : new Date();

  const safeDate = Number.isNaN(dateObj.getTime()) ? new Date() : dateObj;

  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
    });
    const parts = formatter.formatToParts(safeDate);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
    const year = parseInt(get('year'), 10);
    const month = parseInt(get('month'), 10);
    const day = parseInt(get('day'), 10);
    const weekdayMap: Record<string, number> = {
      Sun: 0,
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6,
    };
    const weekday = weekdayMap[get('weekday')] ?? safeDate.getDay();
    return {
      year,
      month,
      day,
      weekday,
      dateString: `${year}-${pad2(month)}-${pad2(day)}`,
    };
  } catch {
    const year = safeDate.getFullYear();
    const month = safeDate.getMonth() + 1;
    const day = safeDate.getDate();
    return {
      year,
      month,
      day,
      weekday: safeDate.getDay(),
      dateString: `${year}-${pad2(month)}-${pad2(day)}`,
    };
  }
}

/**
 * Adds N calendar days to a VietnamDateParts cleanly in UTC calendar space.
 */
function addCalendarDays(parts: VietnamDateParts, offsetDays: number): VietnamDateParts {
  const nextUtc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + offsetDays));
  const year = nextUtc.getUTCFullYear();
  const month = nextUtc.getUTCMonth() + 1;
  const day = nextUtc.getUTCDate();
  return {
    year,
    month,
    day,
    weekday: nextUtc.getUTCDay(),
    dateString: `${year}-${pad2(month)}-${pad2(day)}`,
  };
}

/**
 * Resolves a single school week_of_month (1..5) to a template menu week (1..4).
 */
export function resolveMenuWeekForMonthWeek(params: {
  year: number;
  month: number;
  weekOfMonth: number;
  config?: Partial<MenuCycleConfig> | null;
  assignments?: MenuCalendarAssignment[] | null;
}): number {
  const { year, month, weekOfMonth, config, assignments } = params;
  const cycleMode = config?.cycle_mode === 'MANUAL_CALENDAR' ? 'MANUAL_CALENDAR' : 'AUTO_ROTATE_4';
  const week5Fallback = normalizeWeek5Fallback(
    config?.week_5_fallback ?? (config as any)?.week5_fallback
  );

  if (cycleMode === 'MANUAL_CALENDAR' && Array.isArray(assignments)) {
    const found = assignments.find(
      (a) =>
        Number(a.year) === year &&
        Number(a.month) === month &&
        Number(a.week_of_month) === weekOfMonth
    );
    if (found && found.assigned_menu_week >= 1 && found.assigned_menu_week <= 4) {
      return Number(found.assigned_menu_week);
    }
  }

  if (weekOfMonth >= 1 && weekOfMonth <= 4) {
    return weekOfMonth;
  }
  return week5Fallback;
}

/**
 * Computes actual school weeks (Monday-Friday only) of a given month.
 * - Weekends (Sat/Sun) are excluded; if day 1 is Sat or Sun, Week 1 starts on the first Monday.
 * - Every month always yields 4 or 5 school weeks.
 */
export function getSchoolWeeksOfMonth(params: {
  year: number;
  month: number;
  config?: Partial<MenuCycleConfig> | null;
  assignments?: MenuCalendarAssignment[] | null;
  currentWeekOfMonth?: number | null;
}): MonthWeekInfo[] {
  const { year, month, config, assignments, currentWeekOfMonth } = params;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const weekBuckets: MonthSchoolDayInfo[][] = [];
  let currentBucket: MonthSchoolDayInfo[] = [];

  for (let d = 1; d <= daysInMonth; d++) {
    const dow = new Date(Date.UTC(year, month - 1, d)).getUTCDay();
    if (dow === 0 || dow === 6) continue; // Skip Saturday & Sunday

    if (currentBucket.length > 0 && dow === 1) {
      weekBuckets.push(currentBucket);
      currentBucket = [];
    }

    const dateShort = `${pad2(d)}/${pad2(month)}`;
    currentBucket.push({
      date: `${year}-${pad2(month)}-${pad2(d)}`,
      day: d,
      day_of_week: WEEKDAY_TO_ENUM[dow],
      weekday_number: dow,
      short_label: `${WEEKDAY_VI_SHORT[dow]} (${dateShort})`,
      date_short: dateShort,
    });
  }

  if (currentBucket.length > 0) {
    weekBuckets.push(currentBucket);
  }

  return weekBuckets.map((days, index) => {
    const weekOfMonth = index + 1;
    const first = days[0];
    const last = days[days.length - 1];
    const dateRangeLabel =
      first.date === last.date ? first.date_short : `${first.date_short} - ${last.date_short}`;
    const firstWeekdayLabel = WEEKDAY_VI_NUMERIC[first.weekday_number];
    const lastWeekdayLabel = WEEKDAY_VI_NUMERIC[last.weekday_number];
    const schoolDaysLabel =
      first.date === last.date
        ? `${firstWeekdayLabel} (${first.date_short})`
        : `${firstWeekdayLabel} - ${lastWeekdayLabel} (${dateRangeLabel})`;

    return {
      week_of_month: weekOfMonth,
      year,
      month,
      start_date: first.date,
      end_date: last.date,
      date_range_label: dateRangeLabel,
      school_days_label: schoolDaysLabel,
      assigned_menu_week: resolveMenuWeekForMonthWeek({
        year,
        month,
        weekOfMonth,
        config,
        assignments,
      }),
      is_current: currentWeekOfMonth === weekOfMonth,
      days,
    };
  });
}

/**
 * Resolves full menu cycle context for a date (defaulting to today in Vietnam timezone).
 * On Saturday/Sunday, automatically shifts effective date to next Monday and returns preview metadata.
 */
export function resolveMenuCycleContext(params?: {
  dateInput?: Date | string | null;
  config?: Partial<MenuCycleConfig> | null;
  assignments?: MenuCalendarAssignment[] | null;
  displayYear?: number;
  displayMonth?: number;
}): MenuCycleResolution {
  const targetParts = getVietnamDateParts(params?.dateInput);
  const isWeekend = targetParts.weekday === 0 || targetParts.weekday === 6;

  // On Saturday (+2) or Sunday (+1), preview next Monday's menu
  const effectiveParts = isWeekend
    ? addCalendarDays(targetParts, targetParts.weekday === 6 ? 2 : 1)
    : targetParts;

  const config: MenuCycleConfig = {
    id: params?.config?.id || 'default',
    cycle_mode:
      params?.config?.cycle_mode === 'MANUAL_CALENDAR' ? 'MANUAL_CALENDAR' : 'AUTO_ROTATE_4',
    week_5_fallback: normalizeWeek5Fallback(
      params?.config?.week_5_fallback ?? (params?.config as any)?.week5_fallback
    ),
    updated_by: params?.config?.updated_by ?? null,
    updated_at: params?.config?.updated_at,
  };

  const effectiveMonthWeeks = getSchoolWeeksOfMonth({
    year: effectiveParts.year,
    month: effectiveParts.month,
    config,
    assignments: params?.assignments,
  });

  const matchedWeek =
    effectiveMonthWeeks.find((w) =>
      w.days.some((d) => d.date === effectiveParts.dateString)
    ) || effectiveMonthWeeks[0];

  const weekOfMonth = matchedWeek ? matchedWeek.week_of_month : 1;
  const menuWeekNumber = matchedWeek
    ? matchedWeek.assigned_menu_week
    : resolveMenuWeekForMonthWeek({
        year: effectiveParts.year,
        month: effectiveParts.month,
        weekOfMonth,
        config,
        assignments: params?.assignments,
      });

  const targetDisplayYear = params?.displayYear || effectiveParts.year;
  const targetDisplayMonth = params?.displayMonth || effectiveParts.month;
  const isSameEffectiveMonth =
    targetDisplayYear === effectiveParts.year && targetDisplayMonth === effectiveParts.month;

  const monthWeeks = getSchoolWeeksOfMonth({
    year: targetDisplayYear,
    month: targetDisplayMonth,
    config,
    assignments: params?.assignments,
    currentWeekOfMonth: isSameEffectiveMonth ? weekOfMonth : null,
  });

  const dayOfWeek = WEEKDAY_TO_ENUM[effectiveParts.weekday] || 'MONDAY';
  const weekdayVi = WEEKDAY_VI_FULL[effectiveParts.weekday] || 'Thứ Hai';
  const effectiveDateShort = `${pad2(effectiveParts.day)}/${pad2(effectiveParts.month)}`;
  const effectiveDateFormatted = `${effectiveDateShort}/${effectiveParts.year}`;
  const shortDisplayLabel = `Tuần ${weekOfMonth} (Tháng ${effectiveParts.month})`;
  const todayCardTitle =
    weekOfMonth === 5
      ? `Thực đơn hôm nay • Tuần 5 (Áp dụng theo Thực đơn Tuần ${menuWeekNumber})`
      : `Thực đơn hôm nay`;

  return {
    target_date: targetParts.dateString,
    effective_date: effectiveParts.dateString,
    is_weekend: isWeekend,
    weekend_notice: isWeekend ? 'Trường nghỉ cuối tuần' : null,
    preview_label: isWeekend
      ? `Xem trước: ${weekdayVi}, ngày ${effectiveDateShort}`
      : null,
    year: effectiveParts.year,
    month: effectiveParts.month,
    day: effectiveParts.day,
    day_of_week: dayOfWeek,
    weekday_vi: weekdayVi,
    effective_date_formatted: effectiveDateFormatted,
    week_of_month: weekOfMonth,
    menu_week_number: menuWeekNumber,
    cycle_mode: config.cycle_mode,
    week_5_fallback: config.week_5_fallback,
    display_label: `Tuần ${weekOfMonth} (Tháng ${effectiveParts.month}/${effectiveParts.year})`,
    short_display_label: shortDisplayLabel,
    full_date_label: `${weekdayVi}, ngày ${effectiveDateFormatted} • ${shortDisplayLabel}`,
    today_card_title: todayCardTitle,
    month_weeks: monthWeeks,
  };
}

/**
 * Backward-compatible helper: returns resolved menu week (1 to 4) for current Vietnam school week.
 */
export function getCurrentMenuWeek(currentDate: Date = new Date()): number {
  return resolveMenuCycleContext({ dateInput: currentDate }).menu_week_number;
}

/**
 * Converts JavaScript Date weekday (in Vietnam timezone) to DayOfWeek enum.
 * Saturday/Sunday preview Monday.
 */
export function getDayOfWeekEnum(date: Date = new Date()): DayOfWeek {
  const parts = getVietnamDateParts(date);
  return WEEKDAY_TO_ENUM[parts.weekday] || 'MONDAY';
}


const DAY_ENUM_LABELS: Record<'vi' | 'en', { full: Record<DayOfWeek, string>; short: Record<DayOfWeek, string> }> = {
  vi: {
    full: {
      MONDAY: 'Thứ Hai',
      TUESDAY: 'Thứ Ba',
      WEDNESDAY: 'Thứ Tư',
      THURSDAY: 'Thứ Năm',
      FRIDAY: 'Thứ Sáu',
    },
    short: {
      MONDAY: 'Thứ 2',
      TUESDAY: 'Thứ 3',
      WEDNESDAY: 'Thứ 4',
      THURSDAY: 'Thứ 5',
      FRIDAY: 'Thứ 6',
    },
  },
  en: {
    full: {
      MONDAY: 'Monday',
      TUESDAY: 'Tuesday',
      WEDNESDAY: 'Wednesday',
      THURSDAY: 'Thursday',
      FRIDAY: 'Friday',
    },
    short: {
      MONDAY: 'Mon',
      TUESDAY: 'Tue',
      WEDNESDAY: 'Wed',
      THURSDAY: 'Thu',
      FRIDAY: 'Fri',
    },
  },
};

const EN_MONTH_SHORT = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function getLocalizedDayLabel(
  day: DayOfWeek,
  language: 'vi' | 'en' = 'vi',
  style: 'full' | 'short' = 'full'
): string {
  return DAY_ENUM_LABELS[language]?.[style]?.[day] || DAY_ENUM_LABELS.vi[style][day] || day;
}

export function formatMenuCycleDisplay(
  resolution: MenuCycleResolution,
  language: 'vi' | 'en' = 'vi'
): {
  weekdayLabel: string;
  shortDisplayLabel: string;
  displayLabel: string;
  fullDateLabel: string;
  todayCardTitle: string;
  weekendNotice: string | null;
  previewLabel: string | null;
} {
  if (language !== 'en') {
    return {
      weekdayLabel: resolution.weekday_vi,
      shortDisplayLabel: resolution.short_display_label,
      displayLabel: resolution.display_label,
      fullDateLabel: resolution.full_date_label,
      todayCardTitle: resolution.today_card_title,
      weekendNotice: resolution.weekend_notice,
      previewLabel: resolution.preview_label,
    };
  }

  const weekdayLabel = getLocalizedDayLabel(resolution.day_of_week, 'en', 'full');
  const monthShort = EN_MONTH_SHORT[resolution.month] || `M${resolution.month}`;
  const effectiveShort = `${pad2(resolution.day)}/${pad2(resolution.month)}`;
  const shortDisplayLabel = `Week ${resolution.week_of_month} (${monthShort})`;
  const displayLabel = `Week ${resolution.week_of_month} (${monthShort} ${resolution.year})`;
  const fullDateLabel = `${weekdayLabel}, ${resolution.effective_date_formatted} • ${shortDisplayLabel}`;
  const todayCardTitle =
    resolution.week_of_month === 5
      ? `Today's Menu • Week 5 (Menu Wk ${resolution.menu_week_number})`
      : `Today's Menu`;

  return {
    weekdayLabel,
    shortDisplayLabel,
    displayLabel,
    fullDateLabel,
    todayCardTitle,
    weekendNotice: resolution.is_weekend ? 'School Closed (Weekend)' : null,
    previewLabel: resolution.is_weekend
      ? `Preview: ${weekdayLabel}, ${effectiveShort}`
      : null,
  };
}

/**
 * Helper to check if a dish contains an allergen matching student allergies string
 */
export function checkDishAllergen(
  dishName: string,
  dishAllergens: string[] | undefined,
  studentAllergies: string | undefined,
  language: 'vi' | 'en' = 'vi'
): { hasAllergen: boolean; warningLabel?: string } {
  if (!studentAllergies || studentAllergies.toLowerCase().includes('không') || studentAllergies.trim() === '') {
    return { hasAllergen: false };
  }

  const isEn = language === 'en';
  const normalizedStudent = studentAllergies.toLowerCase();

  // Check dish allergens list
  if (dishAllergens && dishAllergens.length > 0) {
    for (const alg of dishAllergens) {
      if (normalizedStudent.includes(alg.toLowerCase()) || alg.toLowerCase().includes(normalizedStudent)) {
        return {
          hasAllergen: true,
          warningLabel: isEn ? `Contains ${alg}` : `Có ${alg}`,
        };
      }
    }
  }

  // Check keywords in dish name
  const allergenKeywords = [
    { key: 'tôm', labelVi: 'Hải sản / Tôm', labelEn: 'Seafood / Shrimp' },
    { key: 'hải sản', labelVi: 'Hải sản', labelEn: 'Seafood' },
    { key: 'sữa', labelVi: 'Sữa bò (Lactose)', labelEn: "Cow's milk (Lactose)" },
    { key: 'trứng', labelVi: 'Trứng', labelEn: 'Egg' },
    { key: 'lạc', labelVi: 'Đậu phộng', labelEn: 'Peanuts' },
    { key: 'đậu phộng', labelVi: 'Đậu phộng', labelEn: 'Peanuts' },
  ];

  for (const item of allergenKeywords) {
    if (normalizedStudent.includes(item.key) && dishName.toLowerCase().includes(item.key)) {
      return {
        hasAllergen: true,
        warningLabel: isEn ? `Contains ${item.labelEn}` : `Có ${item.labelVi}`,
      };
    }
  }

  return { hasAllergen: false };
}

// FULL 4-WEEK ROTATING MENU SEED DATA (5 MEALS/DAY: BREAKFAST, LUNCH_MAIN, LUNCH_SOUP, DESSERT, AFTERNOON_SNACK)
export const INITIAL_4WEEK_MENU: WeeklyMenu[] = [
  // --- TUẦN 1 ---
  { id: 'm-w1-mon-1', week_number: 1, day_of_week: 'MONDAY', meal_type: 'BREAKFAST', dish_name: 'Cháo sườn non hạt sen', allergens: [] },
  { id: 'm-w1-mon-2', week_number: 1, day_of_week: 'MONDAY', meal_type: 'LUNCH_MAIN', dish_name: 'Thịt lợn rim nấm xào ngũ sắc', allergens: [] },
  { id: 'm-w1-mon-3', week_number: 1, day_of_week: 'MONDAY', meal_type: 'LUNCH_SOUP', dish_name: 'Canh bí đỏ thịt băm', allergens: [] },
  { id: 'm-w1-mon-4', week_number: 1, day_of_week: 'MONDAY', meal_type: 'DESSERT', dish_name: 'Dưa hấu tươi', allergens: [] },
  { id: 'm-w1-mon-5', week_number: 1, day_of_week: 'MONDAY', meal_type: 'AFTERNOON_SNACK', dish_name: 'Sữa học đường & Bánh flan', allergens: ['Sữa bò', 'Trứng'] },

  { id: 'm-w1-tue-1', week_number: 1, day_of_week: 'TUESDAY', meal_type: 'BREAKFAST', dish_name: 'Bún bò Huế nhỏ mầm non', allergens: [] },
  { id: 'm-w1-tue-2', week_number: 1, day_of_week: 'TUESDAY', meal_type: 'LUNCH_MAIN', dish_name: 'Cá hồi sốt cam tỏi', allergens: ['Hải sản'] },
  { id: 'm-w1-tue-3', week_number: 1, day_of_week: 'TUESDAY', meal_type: 'LUNCH_SOUP', dish_name: 'Canh mồng tơi nấu nghêu', allergens: ['Hải sản'] },
  { id: 'm-w1-tue-4', week_number: 1, day_of_week: 'TUESDAY', meal_type: 'DESSERT', dish_name: 'Chuối suôn chín ngọt', allergens: [] },
  { id: 'm-w1-tue-5', week_number: 1, day_of_week: 'TUESDAY', meal_type: 'AFTERNOON_SNACK', dish_name: 'Chè đậu xanh nước cốt dừa', allergens: [] },

  { id: 'm-w1-wed-1', week_number: 1, day_of_week: 'WEDNESDAY', meal_type: 'BREAKFAST', dish_name: 'Phở gà ta băm nhuyễn', allergens: [] },
  { id: 'm-w1-wed-2', week_number: 1, day_of_week: 'WEDNESDAY', meal_type: 'LUNCH_MAIN', dish_name: 'Tôm rim me ngọt mầm non', allergens: ['Tôm', 'Hải sản'] },
  { id: 'm-w1-wed-3', week_number: 1, day_of_week: 'WEDNESDAY', meal_type: 'LUNCH_SOUP', dish_name: 'Canh cải cúc thịt nạc băm', allergens: [] },
  { id: 'm-w1-wed-4', week_number: 1, day_of_week: 'WEDNESDAY', meal_type: 'DESSERT', dish_name: 'Xoài chín cắt miếng', allergens: [] },
  { id: 'm-w1-wed-5', week_number: 1, day_of_week: 'WEDNESDAY', meal_type: 'AFTERNOON_SNACK', dish_name: 'Sữa chua dầm dâu tây', allergens: ['Sữa bò'] },

  { id: 'm-w1-thu-1', week_number: 1, day_of_week: 'THURSDAY', meal_type: 'BREAKFAST', dish_name: 'Bánh mì gối kẹp mứt dâu & Sữa tươi', allergens: ['Sữa bò'] },
  { id: 'm-w1-thu-2', week_number: 1, day_of_week: 'THURSDAY', meal_type: 'LUNCH_MAIN', dish_name: 'Đậu phụ dồn thịt sốt cà chua', allergens: [] },
  { id: 'm-w1-thu-3', week_number: 1, day_of_week: 'THURSDAY', meal_type: 'LUNCH_SOUP', dish_name: 'Canh khoai mỡ nấu tôm tươi', allergens: ['Tôm', 'Hải sản'] },
  { id: 'm-w1-thu-4', week_number: 1, day_of_week: 'THURSDAY', meal_type: 'DESSERT', dish_name: 'Quýt đường ngọt', allergens: [] },
  { id: 'm-w1-thu-5', week_number: 1, day_of_week: 'THURSDAY', meal_type: 'AFTERNOON_SNACK', dish_name: 'Súp cua gà nấm tuyết', allergens: ['Hải sản', 'Trứng'] },

  { id: 'm-w1-fri-1', week_number: 1, day_of_week: 'FRIDAY', meal_type: 'BREAKFAST', dish_name: 'Bánh bơ nướng & Sữa hạt dinh dưỡng', allergens: ['Sữa bò'] },
  { id: 'm-w1-fri-2', week_number: 1, day_of_week: 'FRIDAY', meal_type: 'LUNCH_MAIN', dish_name: 'Chả lợn nướng lá lốt & Trứng cuộn', allergens: ['Trứng'] },
  { id: 'm-w1-fri-3', week_number: 1, day_of_week: 'FRIDAY', meal_type: 'LUNCH_SOUP', dish_name: 'Canh rau ngót nấu giàn cua', allergens: ['Hải sản'] },
  { id: 'm-w1-fri-4', week_number: 1, day_of_week: 'FRIDAY', meal_type: 'DESSERT', dish_name: 'Thạch rau câu trái cây', allergens: [] },
  { id: 'm-w1-fri-5', week_number: 1, day_of_week: 'FRIDAY', meal_type: 'AFTERNOON_SNACK', dish_name: 'Bánh bao nhân thịt trứng cút', allergens: ['Trứng'] },

  // --- TUẦN 2 (Khớp TC-MENU-01: Nui thịt heo, Gà kho mắm, Canh rau dền nấu tôm, Nabati, Bún cá) ---
  { id: 'm-w2-tue-1', week_number: 2, day_of_week: 'TUESDAY', meal_type: 'BREAKFAST', dish_name: 'Nui thịt heo băm rau củ', allergens: [] },
  { id: 'm-w2-tue-2', week_number: 2, day_of_week: 'TUESDAY', meal_type: 'LUNCH_MAIN', dish_name: 'Gà kho mắm gừng nhẹ mầm non', allergens: [] },
  { id: 'm-w2-tue-3', week_number: 2, day_of_week: 'TUESDAY', meal_type: 'LUNCH_SOUP', dish_name: 'Canh rau dền nấu tôm tươi', allergens: ['Tôm', 'Hải sản'] },
  { id: 'm-w2-tue-4', week_number: 2, day_of_week: 'TUESDAY', meal_type: 'DESSERT', dish_name: 'Bánh Nabati xốp mềm', allergens: ['Sữa bò'] },
  { id: 'm-w2-tue-5', week_number: 2, day_of_week: 'TUESDAY', meal_type: 'AFTERNOON_SNACK', dish_name: 'Bún cá rô đồng rút xương', allergens: ['Hải sản'] },

  { id: 'm-w2-mon-1', week_number: 2, day_of_week: 'MONDAY', meal_type: 'BREAKFAST', dish_name: 'Cháo lươn xứ Nghệ mềm mầm non', allergens: ['Hải sản'] },
  { id: 'm-w2-mon-2', week_number: 2, day_of_week: 'MONDAY', meal_type: 'LUNCH_MAIN', dish_name: 'Thịt bò xào khoai tây sợi', allergens: [] },
  { id: 'm-w2-mon-3', week_number: 2, day_of_week: 'MONDAY', meal_type: 'LUNCH_SOUP', dish_name: 'Canh bí xanh nấu sườn', allergens: [] },
  { id: 'm-w2-mon-4', week_number: 2, day_of_week: 'MONDAY', meal_type: 'DESSERT', dish_name: 'Táo Mỹ gọt vỏ', allergens: [] },
  { id: 'm-w2-mon-5', week_number: 2, day_of_week: 'MONDAY', meal_type: 'AFTERNOON_SNACK', dish_name: 'Sữa đậu nành & Bánh quy', allergens: [] },

  { id: 'm-w2-wed-1', week_number: 2, day_of_week: 'WEDNESDAY', meal_type: 'BREAKFAST', dish_name: 'Bánh mỳ gối phết bơ tỏi & Sữa', allergens: ['Sữa bò'] },
  { id: 'm-w2-wed-2', week_number: 2, day_of_week: 'WEDNESDAY', meal_type: 'LUNCH_MAIN', dish_name: 'Cá diêu hồng chiên xù', allergens: ['Hải sản'] },
  { id: 'm-w2-wed-3', week_number: 2, day_of_week: 'WEDNESDAY', meal_type: 'LUNCH_SOUP', dish_name: 'Canh chua cá chép thì là', allergens: ['Hải sản'] },
  { id: 'm-w2-wed-4', week_number: 2, day_of_week: 'WEDNESDAY', meal_type: 'DESSERT', dish_name: 'Chuối tây chín', allergens: [] },
  { id: 'm-w2-wed-5', week_number: 2, day_of_week: 'WEDNESDAY', meal_type: 'AFTERNOON_SNACK', dish_name: 'Cháo gà hạt sen', allergens: [] },

  { id: 'm-w2-thu-1', week_number: 2, day_of_week: 'THURSDAY', meal_type: 'BREAKFAST', dish_name: 'Bún mọc sườn non mầm non', allergens: [] },
  { id: 'm-w2-thu-2', week_number: 2, day_of_week: 'THURSDAY', meal_type: 'LUNCH_MAIN', dish_name: 'Thịt lợn kho trứng cút', allergens: ['Trứng'] },
  { id: 'm-w2-thu-3', week_number: 2, day_of_week: 'THURSDAY', meal_type: 'LUNCH_SOUP', dish_name: 'Canh bắp cải nấu thịt băm', allergens: [] },
  { id: 'm-w2-thu-4', week_number: 2, day_of_week: 'THURSDAY', meal_type: 'DESSERT', dish_name: 'Ổi hồng gọt vỏ', allergens: [] },
  { id: 'm-w2-thu-5', week_number: 2, day_of_week: 'THURSDAY', meal_type: 'AFTERNOON_SNACK', dish_name: 'Sữa chua nếp cẩm mầm non', allergens: ['Sữa bò'] },

  { id: 'm-w2-fri-1', week_number: 2, day_of_week: 'FRIDAY', meal_type: 'BREAKFAST', dish_name: 'Mỳ Ý sốt bò băm phô mai', allergens: ['Sữa bò'] },
  { id: 'm-w2-fri-2', week_number: 2, day_of_week: 'FRIDAY', meal_type: 'LUNCH_MAIN', dish_name: 'Chả mực Hạ Long viên nhỏ', allergens: ['Hải sản'] },
  { id: 'm-w2-fri-3', week_number: 2, day_of_week: 'FRIDAY', meal_type: 'LUNCH_SOUP', dish_name: 'Canh mồng tơi nấu cua đồng', allergens: ['Hải sản'] },
  { id: 'm-w2-fri-4', week_number: 2, day_of_week: 'FRIDAY', meal_type: 'DESSERT', dish_name: 'Cam sành vắt nước', allergens: [] },
  { id: 'm-w2-fri-5', week_number: 2, day_of_week: 'FRIDAY', meal_type: 'AFTERNOON_SNACK', dish_name: 'Bánh su kem mầm non', allergens: ['Sữa bò', 'Trứng'] },

  // --- TUẦN 3 ---
  { id: 'm-w3-mon-1', week_number: 3, day_of_week: 'MONDAY', meal_type: 'BREAKFAST', dish_name: 'Cháo tôm bí đỏ dinh dưỡng', allergens: ['Tôm', 'Hải sản'] },
  { id: 'm-w3-mon-2', week_number: 3, day_of_week: 'MONDAY', meal_type: 'LUNCH_MAIN', dish_name: 'Thịt đùi lợn rim dừa thơm', allergens: [] },
  { id: 'm-w3-mon-3', week_number: 3, day_of_week: 'MONDAY', meal_type: 'LUNCH_SOUP', dish_name: 'Canh tần xá nấu thịt', allergens: [] },
  { id: 'm-w3-mon-4', week_number: 3, day_of_week: 'MONDAY', meal_type: 'DESSERT', dish_name: 'Dưa lê ngọt mầm non', allergens: [] },
  { id: 'm-w3-mon-5', week_number: 3, day_of_week: 'MONDAY', meal_type: 'AFTERNOON_SNACK', dish_name: 'Sữa tươi & Bánh quy bơ', allergens: ['Sữa bò'] },

  { id: 'm-w3-tue-1', week_number: 3, day_of_week: 'TUESDAY', meal_type: 'BREAKFAST', dish_name: 'Bánh giầy giò nạc nhỏ', allergens: [] },
  { id: 'm-w3-tue-2', week_number: 3, day_of_week: 'TUESDAY', meal_type: 'LUNCH_MAIN', dish_name: 'Cá basa sốt cà chua', allergens: ['Hải sản'] },
  { id: 'm-w3-tue-3', week_number: 3, day_of_week: 'TUESDAY', meal_type: 'LUNCH_SOUP', dish_name: 'Canh bí đỏ nấu tôm', allergens: ['Tôm', 'Hải sản'] },
  { id: 'm-w3-tue-4', week_number: 3, day_of_week: 'TUESDAY', meal_type: 'DESSERT', dish_name: 'Đu đủ chín', allergens: [] },
  { id: 'm-w3-tue-5', week_number: 3, day_of_week: 'TUESDAY', meal_type: 'AFTERNOON_SNACK', dish_name: 'Chè hạt sen đậu đỏ', allergens: [] },

  { id: 'm-w3-wed-1', week_number: 3, day_of_week: 'WEDNESDAY', meal_type: 'BREAKFAST', dish_name: 'Phở bò chín mầm non', allergens: [] },
  { id: 'm-w3-wed-2', week_number: 3, day_of_week: 'WEDNESDAY', meal_type: 'LUNCH_MAIN', dish_name: 'Gà chiên mắm bơ thơm', allergens: [] },
  { id: 'm-w3-wed-3', week_number: 3, day_of_week: 'WEDNESDAY', meal_type: 'LUNCH_SOUP', dish_name: 'Canh khoai mỡ nấu thịt', allergens: [] },
  { id: 'm-w3-wed-4', week_number: 3, day_of_week: 'WEDNESDAY', meal_type: 'DESSERT', dish_name: 'Chuối ngự', allergens: [] },
  { id: 'm-w3-wed-5', week_number: 3, day_of_week: 'WEDNESDAY', meal_type: 'AFTERNOON_SNACK', dish_name: 'Súp ngô ngọt gà xé', allergens: ['Trứng'] },

  { id: 'm-w3-thu-1', week_number: 3, day_of_week: 'THURSDAY', meal_type: 'BREAKFAST', dish_name: 'Cháo thịt băm cà rốt', allergens: [] },
  { id: 'm-w3-thu-2', week_number: 3, day_of_week: 'THURSDAY', meal_type: 'LUNCH_MAIN', dish_name: 'Tôm hấp nước dừa mầm non', allergens: ['Tôm', 'Hải sản'] },
  { id: 'm-w3-thu-3', week_number: 3, day_of_week: 'THURSDAY', meal_type: 'LUNCH_SOUP', dish_name: 'Canh rau ngót nấu thịt băm', allergens: [] },
  { id: 'm-w3-thu-4', week_number: 3, day_of_week: 'THURSDAY', meal_type: 'DESSERT', dish_name: 'Mận Hà Nội ngâm ngọt', allergens: [] },
  { id: 'm-w3-thu-5', week_number: 3, day_of_week: 'THURSDAY', meal_type: 'AFTERNOON_SNACK', dish_name: 'Bánh nướng đậu xanh & Sữa', allergens: ['Sữa bò'] },

  { id: 'm-w3-fri-1', week_number: 3, day_of_week: 'FRIDAY', meal_type: 'BREAKFAST', dish_name: 'Bún chả lợn mầm non', allergens: [] },
  { id: 'm-w3-fri-2', week_number: 3, day_of_week: 'FRIDAY', meal_type: 'LUNCH_MAIN', dish_name: 'Bò nướng tảng viên bơ', allergens: [] },
  { id: 'm-w3-fri-3', week_number: 3, day_of_week: 'FRIDAY', meal_type: 'LUNCH_SOUP', dish_name: 'Canh chua tôm thơm', allergens: ['Tôm', 'Hải sản'] },
  { id: 'm-w3-fri-4', week_number: 3, day_of_week: 'FRIDAY', meal_type: 'DESSERT', dish_name: 'Dưa hấu đỏ', allergens: [] },
  { id: 'm-w3-fri-5', week_number: 3, day_of_week: 'FRIDAY', meal_type: 'AFTERNOON_SNACK', dish_name: 'Sữa chua nha đam mầm non', allergens: ['Sữa bò'] },

  // --- TUẦN 4 (Khớp TC-MENU-03: Canh cải thảo tôm) ---
  { id: 'm-w4-mon-1', week_number: 4, day_of_week: 'MONDAY', meal_type: 'BREAKFAST', dish_name: 'Cháo cua đồng hạt kê', allergens: ['Hải sản'] },
  { id: 'm-w4-mon-2', week_number: 4, day_of_week: 'MONDAY', meal_type: 'LUNCH_MAIN', dish_name: 'Thịt lợn luộc chấm sốt cà', allergens: [] },
  { id: 'm-w4-mon-3', week_number: 4, day_of_week: 'MONDAY', meal_type: 'LUNCH_SOUP', dish_name: 'Canh bí xanh tôm tươi', allergens: ['Tôm', 'Hải sản'] },
  { id: 'm-w4-mon-4', week_number: 4, day_of_week: 'MONDAY', meal_type: 'DESSERT', dish_name: 'Táo ta gọt vỏ', allergens: [] },
  { id: 'm-w4-mon-5', week_number: 4, day_of_week: 'MONDAY', meal_type: 'AFTERNOON_SNACK', dish_name: 'Sữa hạt sen dừa', allergens: [] },

  { id: 'm-w4-tue-1', week_number: 4, day_of_week: 'TUESDAY', meal_type: 'BREAKFAST', dish_name: 'Nui xào bò mầm non', allergens: [] },
  { id: 'm-w4-tue-2', week_number: 4, day_of_week: 'TUESDAY', meal_type: 'LUNCH_MAIN', dish_name: 'Cá quả rim gừng thơm', allergens: ['Hải sản'] },
  { id: 'm-w4-tue-3', week_number: 4, day_of_week: 'TUESDAY', meal_type: 'LUNCH_SOUP', dish_name: 'Canh rau cải nấu nạc băm', allergens: [] },
  { id: 'm-w4-tue-4', week_number: 4, day_of_week: 'TUESDAY', meal_type: 'DESSERT', dish_name: 'Dưa gang ngọt', allergens: [] },
  { id: 'm-w4-tue-5', week_number: 4, day_of_week: 'TUESDAY', meal_type: 'AFTERNOON_SNACK', dish_name: 'Bánh mỳ phết bơ & Sữa', allergens: ['Sữa bò'] },

  { id: 'm-w4-wed-1', week_number: 4, day_of_week: 'WEDNESDAY', meal_type: 'BREAKFAST', dish_name: 'Phở gà rắc hành hoa mầm non', allergens: [] },
  { id: 'm-w4-wed-2', week_number: 4, day_of_week: 'WEDNESDAY', meal_type: 'LUNCH_MAIN', dish_name: 'Trứng chiên thịt nạc & Xúc xích', allergens: ['Trứng'] },
  { id: 'm-w4-wed-3', week_number: 4, day_of_week: 'WEDNESDAY', meal_type: 'LUNCH_SOUP', dish_name: 'Canh mồng tơi nấu tôm khô', allergens: ['Tôm', 'Hải sản'] },
  { id: 'm-w4-wed-4', week_number: 4, day_of_week: 'WEDNESDAY', meal_type: 'DESSERT', dish_name: 'Chuối suôn chín', allergens: [] },
  { id: 'm-w4-wed-5', week_number: 4, day_of_week: 'WEDNESDAY', meal_type: 'AFTERNOON_SNACK', dish_name: 'Chè khoai môn cốt dừa', allergens: [] },

  { id: 'm-w4-thu-1', week_number: 4, day_of_week: 'THURSDAY', meal_type: 'BREAKFAST', dish_name: 'Bánh mì sandwich mứt cam', allergens: [] },
  { id: 'm-w4-thu-2', week_number: 4, day_of_week: 'THURSDAY', meal_type: 'LUNCH_MAIN', dish_name: 'Gà sốt teriyaki mầm non', allergens: [] },
  { id: 'm-w4-thu-3', week_number: 4, day_of_week: 'THURSDAY', meal_type: 'LUNCH_SOUP', dish_name: 'Canh bắp cải nấu thịt', allergens: [] },
  { id: 'm-w4-thu-4', week_number: 4, day_of_week: 'THURSDAY', meal_type: 'DESSERT', dish_name: 'Bưởi da xanh tách tép', allergens: [] },
  { id: 'm-w4-thu-5', week_number: 4, day_of_week: 'THURSDAY', meal_type: 'AFTERNOON_SNACK', dish_name: 'Sữa chua hoa quả dầm', allergens: ['Sữa bò'] },

  { id: 'm-w4-fri-1', week_number: 4, day_of_week: 'FRIDAY', meal_type: 'BREAKFAST', dish_name: 'Cháo sườn non hạt kê', allergens: [] },
  { id: 'm-w4-fri-2', week_number: 4, day_of_week: 'FRIDAY', meal_type: 'LUNCH_MAIN', dish_name: 'Thịt lợn viên sốt nấm', allergens: [] },
  { id: 'm-w4-fri-3', week_number: 4, day_of_week: 'FRIDAY', meal_type: 'LUNCH_SOUP', dish_name: 'Canh cải thảo tôm tươi', allergens: ['Tôm', 'Hải sản'] },
  { id: 'm-w4-fri-4', week_number: 4, day_of_week: 'FRIDAY', meal_type: 'DESSERT', dish_name: 'Thạch dừa xiêm', allergens: [] },
  { id: 'm-w4-fri-5', week_number: 4, day_of_week: 'FRIDAY', meal_type: 'AFTERNOON_SNACK', dish_name: 'Bánh mì nướng bơ đường & Sữa tươi', allergens: ['Sữa bò'] }
];
