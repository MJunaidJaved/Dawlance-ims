import { type Paisa, paisa } from './money.js';

export interface ScheduleRow {
  readonly installmentNo: number;
  readonly dueDate: string;
  readonly amountPaisa: Paisa;
}

export interface BuildScheduleArgs {
  readonly financedPaisa: Paisa;
  readonly months?: number;
  readonly fixedInstallmentPaisa?: Paisa;
  readonly firstDueDate: string;
  readonly dueDayOfMonth?: number;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseDate(s: string): { year: number; month: number; day: number } {
  const m = DATE_RE.exec(s);
  if (!m) throw new Error(`Invalid date (want YYYY-MM-DD): ${s}`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12) throw new Error(`Invalid month in ${s}`);
  const maxDay = daysInMonth(year, month);
  if (day < 1 || day > maxDay) throw new Error(`Invalid day in ${s}`);
  return { year, month, day };
}

export function formatDate(year: number, month: number, day: number): string {
  return `${pad4(year)}-${pad2(month)}-${pad2(day)}`;
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30;
  return 31;
}

export function isLeapYear(year: number): boolean {
  if (year % 4 !== 0) return false;
  if (year % 100 !== 0) return true;
  return year % 400 === 0;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function pad4(n: number): string {
  return n.toString().padStart(4, '0');
}

export function addMonthsClamped(
  from: { year: number; month: number },
  monthsToAdd: number,
  targetDayOfMonth: number,
): string {
  const absoluteMonths = from.year * 12 + (from.month - 1) + monthsToAdd;
  const year = Math.floor(absoluteMonths / 12);
  const month = (absoluteMonths % 12) + 1;
  const max = daysInMonth(year, month);
  const day = Math.min(targetDayOfMonth, max);
  return formatDate(year, month, day);
}

export function buildSchedule(args: BuildScheduleArgs): ScheduleRow[] {
  if (args.financedPaisa < 1) {
    throw new Error(`financedPaisa must be positive: ${args.financedPaisa}`);
  }
  const start = parseDate(args.firstDueDate);
  const dueDay = args.dueDayOfMonth ?? start.day;
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
    throw new Error(`dueDayOfMonth must be 1..31: ${dueDay}`);
  }

  let months: number;
  let rows: ScheduleRow[];

  if (args.fixedInstallmentPaisa !== undefined) {
    if (args.months !== undefined) {
      throw new Error('Pass either months or fixedInstallmentPaisa, not both');
    }
    if (args.fixedInstallmentPaisa < 1) {
      throw new Error('fixedInstallmentPaisa must be positive');
    }
    months = Math.ceil(args.financedPaisa / args.fixedInstallmentPaisa);
    rows = scheduleFixed(
      args.financedPaisa,
      args.fixedInstallmentPaisa,
      months,
      start,
      args.firstDueDate,
      dueDay,
    );
  } else {
    if (args.months === undefined) {
      throw new Error('Pass either months or fixedInstallmentPaisa');
    }
    if (!Number.isInteger(args.months) || args.months < 1) {
      throw new Error(`months must be an integer >= 1: ${args.months}`);
    }
    months = args.months;
    rows = scheduleEqual(args.financedPaisa, months, start, args.firstDueDate, dueDay);
  }

  let sum = 0;
  for (const r of rows) sum += r.amountPaisa;
  if (sum !== args.financedPaisa) {
    throw new Error(
      `Schedule sum ${sum} does not match financedPaisa ${args.financedPaisa}`,
    );
  }
  return rows;
}

function dueDateFor(
  i: number,
  start: { year: number; month: number; day: number },
  firstDueDateStr: string,
  dueDay: number,
): string {
  if (i === 0) return firstDueDateStr;
  return addMonthsClamped(start, i, dueDay);
}

function scheduleEqual(
  financed: Paisa,
  months: number,
  start: { year: number; month: number; day: number },
  firstDueDateStr: string,
  dueDay: number,
): ScheduleRow[] {
  const base = Math.floor(financed / months);
  const remainder = financed - base * months;
  const rows: ScheduleRow[] = [];
  for (let i = 0; i < months; i++) {
    const amount = i === months - 1 ? base + remainder : base;
    rows.push({
      installmentNo: i + 1,
      dueDate: dueDateFor(i, start, firstDueDateStr, dueDay),
      amountPaisa: paisa(amount),
    });
  }
  return rows;
}

function scheduleFixed(
  financed: Paisa,
  fixed: Paisa,
  months: number,
  start: { year: number; month: number; day: number },
  firstDueDateStr: string,
  dueDay: number,
): ScheduleRow[] {
  const rows: ScheduleRow[] = [];
  let remaining = financed as number;
  for (let i = 0; i < months; i++) {
    const isLast = i === months - 1;
    const amount = isLast ? remaining : (fixed as number);
    remaining -= amount;
    rows.push({
      installmentNo: i + 1,
      dueDate: dueDateFor(i, start, firstDueDateStr, dueDay),
      amountPaisa: paisa(amount),
    });
  }
  return rows;
}
