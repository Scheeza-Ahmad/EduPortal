import { daysLate, feeStatus, lateFineFor } from '../src/utils/fees';
import { addMoney, percentOf, subtractMoney } from '../src/utils/money';
import { monthKey, monthLabel, parseDateOnly, pktDateKey, pktDayStart, pktMonthStart, pktWeekday } from '../src/utils/time';

describe('money', () => {
  it('has no rounding dust', () => {
    expect(addMoney(0.1, 0.2)).toBe(0.3);
    expect(subtractMoney('4999.99', 1666.5)).toBe(3333.49);
    expect(percentOf(4999.99, 33.33)).toBe(1666.5);
  });
});

describe('Pakistan time', () => {
  const lateEvening = new Date('2026-12-31T20:30:00Z'); // 1:30 at night on 1 January in Pakistan

  it('decides which day, month and weekday it is', () => {
    expect(pktDateKey(lateEvening)).toBe('2027-01-01');
    expect(pktWeekday(lateEvening)).toBe('friday');
    expect(pktDayStart(lateEvening).toISOString()).toBe('2026-12-31T19:00:00.000Z');
    expect(pktMonthStart(lateEvening, -1).toISOString()).toBe('2026-11-30T19:00:00.000Z');
    expect(monthLabel(lateEvening)).toBe('January 2027');
  });

  it('refuses days and months that do not exist', () => {
    expect(parseDateOnly('2026-02-31')).toBeNull();
    expect(parseDateOnly('soon')).toBeNull();
    expect(parseDateOnly('2028-02-29')?.toISOString()).toBe('2028-02-29T00:00:00.000Z');
    expect(['2026-09', '2026-13', '2026-9', 'banana'].map((m) => monthKey.safeParse(m).success)).toEqual([true, false, false, false]);
  });
});

describe('late fee', () => {
  const due = new Date('2026-12-10T00:00:00Z');
  const rule = { isActive: true, gracePeriodDays: 5, finePerPeriod: 100, periodDays: 7 };
  const on = (date: string) => new Date(`${date}T12:00:00+05:00`);

  it('starts after the due day, the free days and one full period', () => {
    expect(daysLate(due, on('2026-12-10'))).toBe(0);
    expect(daysLate(due, on('2026-12-11'))).toBe(1);
    expect(['2026-12-15', '2026-12-21', '2026-12-22', '2026-12-29'].map((d) => lateFineFor(due, rule, on(d)))).toEqual([0, 0, 100, 200]);
    expect(lateFineFor(due, { ...rule, isActive: false }, on('2027-06-01'))).toBe(0);
    expect(lateFineFor(due, null, on('2027-06-01'))).toBe(0);
  });

  it('decides the status', () => {
    expect(feeStatus(0, 100, due, on('2026-12-10'))).toBe('unpaid');
    expect(feeStatus(40, 100, due, on('2026-12-10'))).toBe('partial');
    expect(feeStatus(40, 100, due, on('2026-12-11'))).toBe('overdue');
    expect(feeStatus(100, 100, due, on('2026-12-11'))).toBe('paid');
  });
});
