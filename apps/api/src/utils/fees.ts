import { FeeStatus, Prisma } from '@prisma/client';
import { addMoney, fromPaisa, MoneyLike, toPaisa } from './money';
import { prisma } from './prisma';
import { dateOnly, pktDateKey } from './time';

/**
 * A fee's late fine and "overdue" status depend on today's date, so the
 * values stored on an unpaid StudentFee row go stale by themselves. They are
 * therefore worked out here every time a fee is shown or paid; the row only
 * keeps the final figures once the fee is settled. Every screen, the challan
 * and the payment check use this file, so they always agree on the amount.
 */
export interface LateRule {
  isActive: boolean;
  gracePeriodDays: number;
  finePerPeriod: MoneyLike;
  periodDays: number;
}

interface FeeAmounts {
  netPayable: Prisma.Decimal;
  paidAmount: Prisma.Decimal;
  lateFine: Prisma.Decimal;
  totalDue: Prisma.Decimal;
  status: FeeStatus;
  dueDate: Date;
}

export interface CurrentFee {
  lateFine: number;
  totalDue: number;
  status: FeeStatus;
}

export async function getLateRule(schoolId: string | null | undefined): Promise<LateRule | null> {
  return schoolId ? prisma.lateFeeRule.findUnique({ where: { schoolId } }) : null;
}

/** Whole calendar days (PKT) past the due date; 0 on the due date itself. */
export function daysLate(dueDate: Date, at: Date = new Date()): number {
  const day = (d: Date) => dateOnly(pktDateKey(d)).getTime();
  return Math.max(0, Math.round((day(at) - day(dueDate)) / (24 * 60 * 60 * 1000)));
}

export function lateFineFor(dueDate: Date, rule: LateRule | null, at: Date = new Date()): number {
  if (!rule || !rule.isActive) return 0;
  const late = daysLate(dueDate, at) - rule.gracePeriodDays;
  if (late <= 0) return 0;
  return fromPaisa(Math.floor(late / rule.periodDays) * toPaisa(rule.finePerPeriod));
}

/** paid / partial / unpaid from the amounts; anything not settled after its due date is overdue. */
export function feeStatus(paidAmount: MoneyLike, totalDue: MoneyLike, dueDate: Date, at: Date = new Date()): FeeStatus {
  if (toPaisa(paidAmount) >= toPaisa(totalDue)) return 'paid';
  if (daysLate(dueDate, at) > 0) return 'overdue';
  return toPaisa(paidAmount) > 0 ? 'partial' : 'unpaid';
}

/** The fee as it stands at `at`: what the late fine is and what has to be paid. */
export function currentFee(fee: FeeAmounts, rule: LateRule | null, at: Date = new Date()): CurrentFee {
  if (fee.status === 'paid') {
    return { lateFine: Number(fee.lateFine), totalDue: Number(fee.totalDue), status: 'paid' };
  }
  const lateFine = lateFineFor(fee.dueDate, rule, at);
  const totalDue = addMoney(fee.netPayable, lateFine);
  return { lateFine, totalDue, status: feeStatus(fee.paidAmount, totalDue, fee.dueDate, at) };
}

/** Same row with its late fine, total and status brought up to date. */
export function withCurrentFee<T extends FeeAmounts>(fee: T, rule: LateRule | null): Omit<T, keyof CurrentFee> & CurrentFee {
  return { ...fee, ...currentFee(fee, rule) };
}
