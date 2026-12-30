import { Response } from 'express';
import { Prisma, FeeStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../utils/prisma';
import {
  addDays,
  dateString,
  MONTH_ERROR,
  monthKey,
  parseDateOnly,
  pktDateKey,
  pktDayStart,
  pktMonthKey,
  pktMonthStart,
  SCHOOL_TIMEZONE,
  monthLabel,
} from '../utils/time';
import { addMoney, money, percentOf, subtractMoney, toPaisa, fromPaisa } from '../utils/money';
import { currentFee, daysLate, feeStatus, getLateRule, LateRule, withCurrentFee } from '../utils/fees';
import { send } from '../utils/response';
import { auditLog } from '../utils/audit';
import { AuthRequest } from '../middleware/auth';

// ---------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------

/** Every route in this controller belongs to a finance/school_admin user, who must have a schoolId. */
function requireSchoolId(req: AuthRequest, res: Response): string | null {
  const schoolId = req.user?.schoolId;
  if (!schoolId) {
    send(res, 403, undefined, 'No school assigned to this account');
    return null;
  }
  return schoolId;
}

/** Keeps money inside the DECIMAL(12,2) columns (a bigger value would be a 500). */
const MAX_MONEY = 100_000_000;

function isUniqueConstraintError(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

// =================================================================
// School Info (read-only — used to prefill the setup wizard)
// GET /api/finance/school-info
// =================================================================

export async function getSchoolInfo(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { id: true, name: true } });
  if (!school) {
    send(res, 404, undefined, 'School not found');
    return;
  }

  send(res, 200, school);
}

// =================================================================
// 1. School Setup (Admin only)
// =================================================================

const settingsSchema = z.object({
  sessionStartMonth: z.number().int().min(1).max(12).optional(),
  termsPerYear: z.number().int().min(1).max(12).optional(),
  invoicePrefix: z.string().min(1).max(20).optional(),
  invoiceFooterText: z.string().max(500).optional().nullable(),
  principalName: z.string().max(120).optional().nullable(),
  address: z.string().max(300).optional().nullable(),
  phone: z.string().max(40).optional().nullable(),
});

// GET /api/finance/setup/settings
export async function getSchoolSettings(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const settings = await prisma.schoolSettings.findUnique({ where: { schoolId } });
  send(res, 200, settings);
}

// POST /api/finance/setup/settings
export async function upsertSchoolSettings(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) {
    send(res, 400, undefined, 'Invalid settings data');
    return;
  }

  const settings = await prisma.schoolSettings.upsert({
    where: { schoolId },
    update: { ...parsed.data },
    create: { schoolId, ...parsed.data },
  });

  await auditLog({
    userId: req.user!.userId,
    action: 'FINANCE_SETTINGS_UPDATE',
    targetTable: 'SchoolSettings',
    targetId: settings.id,
    meta: parsed.data,
    ip: req.ip,
  });

  send(res, 200, settings);
}

const lateFeeRuleSchema = z.object({
  gracePeriodDays: z.number().int().min(0).optional(),
  finePerPeriod: z.number().min(0).max(MAX_MONEY).optional(),
  periodDays: z.number().int().min(1).optional(),
});

// GET /api/finance/setup/late-fee-rule
export async function getLateFeeRule(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const rule = await prisma.lateFeeRule.findUnique({ where: { schoolId } });
  send(res, 200, rule);
}

// POST /api/finance/setup/late-fee-rule
export async function upsertLateFeeRule(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const parsed = lateFeeRuleSchema.safeParse(req.body);
  if (!parsed.success) {
    send(res, 400, undefined, 'Invalid late fee rule data');
    return;
  }

  const rule = await prisma.lateFeeRule.upsert({
    where: { schoolId },
    update: { ...parsed.data },
    create: { schoolId, ...parsed.data },
  });

  await auditLog({
    userId: req.user!.userId,
    action: 'FINANCE_LATE_FEE_RULE_UPDATE',
    targetTable: 'LateFeeRule',
    targetId: rule.id,
    meta: parsed.data,
    ip: req.ip,
  });

  send(res, 200, rule);
}

// =================================================================
// 2. Discount Policies
// =================================================================

// GET /api/finance/discount-policies
export async function getDiscountPolicies(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const policies = await prisma.discountPolicy.findMany({
    where: { schoolId },
    orderBy: { createdAt: 'desc' },
  });

  send(res, 200, { policies });
}

const createDiscountPolicySchema = z.object({
  name: z.string().min(1).max(120),
  discountPercent: z.number().min(0).max(100),
  eligibilityCriteria: z.string().max(500).optional(),
  marksThreshold: z.number().min(0).max(100).optional(),
});

// POST /api/finance/discount-policies
export async function createDiscountPolicy(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const parsed = createDiscountPolicySchema.safeParse(req.body);
  if (!parsed.success) {
    send(res, 400, undefined, 'Invalid discount policy data');
    return;
  }

  const policy = await prisma.discountPolicy.create({
    data: { schoolId, ...parsed.data },
  });

  await auditLog({
    userId: req.user!.userId,
    action: 'DISCOUNT_POLICY_CREATE',
    targetTable: 'DiscountPolicy',
    targetId: policy.id,
    meta: parsed.data,
    ip: req.ip,
  });

  send(res, 201, policy);
}

const updateDiscountPolicySchema = createDiscountPolicySchema.partial().extend({
  isActive: z.boolean().optional(),
});

// PATCH /api/finance/discount-policies/:id
export async function updateDiscountPolicy(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const parsed = updateDiscountPolicySchema.safeParse(req.body);
  if (!parsed.success) {
    send(res, 400, undefined, 'Invalid discount policy data');
    return;
  }

  const existing = await prisma.discountPolicy.findFirst({ where: { id: req.params.id, schoolId } });
  if (!existing) {
    send(res, 404, undefined, 'Discount policy not found');
    return;
  }

  const policy = await prisma.discountPolicy.update({
    where: { id: existing.id },
    data: parsed.data,
  });

  await auditLog({
    userId: req.user!.userId,
    action: 'DISCOUNT_POLICY_UPDATE',
    targetTable: 'DiscountPolicy',
    targetId: policy.id,
    meta: parsed.data,
    ip: req.ip,
  });

  send(res, 200, policy);
}

// DELETE /api/finance/discount-policies/:id
export async function deleteDiscountPolicy(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const existing = await prisma.discountPolicy.findFirst({ where: { id: req.params.id, schoolId } });
  if (!existing) {
    send(res, 404, undefined, 'Discount policy not found');
    return;
  }

  await prisma.discountPolicy.update({ where: { id: existing.id }, data: { isActive: false } });

  await auditLog({
    userId: req.user!.userId,
    action: 'DISCOUNT_POLICY_DELETE',
    targetTable: 'DiscountPolicy',
    targetId: existing.id,
    ip: req.ip,
  });

  send(res, 200, { message: 'Discount policy deactivated' });
}

// =================================================================
// 3. Fee Structure
// =================================================================

// GET /api/finance/fee-structure
export async function getFeeStructure(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const structures = await prisma.feeStructure.findMany({
    where: { schoolId },
    orderBy: [{ classNumber: 'asc' }, { monthYear: 'desc' }],
  });

  const grouped = new Map<number, typeof structures>();
  for (const s of structures) {
    const bucket = grouped.get(s.classNumber);
    if (bucket) bucket.push(s);
    else grouped.set(s.classNumber, [s]);
  }

  const result = Array.from(grouped.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([classNumber, items]) => ({ classNumber, structures: items }));

  send(res, 200, { byClass: result });
}

const createFeeStructureSchema = z.object({
  classNumber: z.number().int().min(1).max(10),
  monthYear: monthKey,
  baseFee: z.number().min(0).max(MAX_MONEY),
  dueDate: z.coerce.date(),
});

// POST /api/finance/fee-structure
export async function createFeeStructure(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const parsed = createFeeStructureSchema.safeParse(req.body);
  if (!parsed.success) {
    const badMonth = parsed.error.issues.some((i) => i.path[0] === 'monthYear');
    send(res, 400, undefined, badMonth ? MONTH_ERROR : 'Invalid fee structure data');
    return;
  }
  const { classNumber, monthYear, baseFee, dueDate } = parsed.data;

  try {
    const structure = await prisma.feeStructure.create({
      data: { schoolId, classNumber, monthYear, baseFee, dueDate },
    });

    // Auto-generate a StudentFee for every active student in this class
    // number (any section), across the whole school.
    const students = await prisma.studentProfile.findMany({
      where: { class: { schoolId, number: classNumber }, user: { isActive: true } },
      select: { userId: true },
    });

    let generatedCount = 0;
    if (students.length > 0) {
      const created = await prisma.studentFee.createMany({
        data: students.map((s) => ({
          studentId: s.userId,
          feeStructureId: structure.id,
          schoolId,
          discountPercent: 0,
          baseFee,
          discountAmount: 0,
          netPayable: baseFee,
          paidAmount: 0,
          lateFine: 0,
          totalDue: baseFee,
          status: 'unpaid' as FeeStatus,
          dueDate,
        })),
        skipDuplicates: true,
      });
      generatedCount = created.count;
    }

    await auditLog({
      userId: req.user!.userId,
      action: 'FEE_STRUCTURE_CREATE',
      targetTable: 'FeeStructure',
      targetId: structure.id,
      meta: { classNumber, monthYear, baseFee, studentFeesGenerated: generatedCount },
      ip: req.ip,
    });

    send(res, 201, { structure, studentFeesGenerated: generatedCount });
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      send(res, 400, undefined, 'A fee structure already exists for this class and month');
      return;
    }
    throw err;
  }
}

// POST /api/finance/fee-structure/:id/sync — catches up students who joined
// the class after this structure was created (and so never got a StudentFee).
export async function syncFeeStructure(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const structure = await prisma.feeStructure.findFirst({ where: { id: req.params.id, schoolId } });
  if (!structure) {
    send(res, 404, undefined, 'Fee structure not found');
    return;
  }

  const [studentsInClass, existingFees] = await Promise.all([
    prisma.studentProfile.findMany({
      where: { class: { schoolId, number: structure.classNumber }, user: { isActive: true } },
      select: { userId: true },
    }),
    prisma.studentFee.findMany({
      where: { feeStructureId: structure.id },
      select: { studentId: true },
    }),
  ]);
  const alreadyHasFee = new Set(existingFees.map((f) => f.studentId));
  const missingStudents = studentsInClass.filter((s) => !alreadyHasFee.has(s.userId));

  let syncedCount = 0;
  if (missingStudents.length > 0) {
    const created = await prisma.studentFee.createMany({
      data: missingStudents.map((s) => ({
        studentId: s.userId,
        feeStructureId: structure.id,
        schoolId,
        discountPercent: 0,
        baseFee: structure.baseFee,
        discountAmount: 0,
        netPayable: structure.baseFee,
        paidAmount: 0,
        lateFine: 0,
        totalDue: structure.baseFee,
        status: 'unpaid' as FeeStatus,
        dueDate: structure.dueDate,
      })),
      skipDuplicates: true,
    });
    syncedCount = created.count;
  }

  await auditLog({
    userId: req.user!.userId,
    action: 'FEE_STRUCTURE_SYNC',
    targetTable: 'FeeStructure',
    targetId: structure.id,
    meta: { syncedCount },
    ip: req.ip,
  });

  send(res, 200, { syncedCount });
}

// =================================================================
// 4. Student Fees
// =================================================================

// GET /api/finance/student-fees
export async function getStudentFees(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const { monthYear, classNumber } = req.query;
  const status = z.nativeEnum(FeeStatus).optional().safeParse(req.query.status || undefined);
  const classNo = z.coerce.number().int().optional().safeParse(classNumber || undefined);
  if (!status.success || !classNo.success) {
    send(res, 400, undefined, 'Invalid filter');
    return;
  }

  const rows = await prisma.studentFee.findMany({
    where: {
      schoolId,
      feeStructure: {
        ...(monthYear ? { monthYear: String(monthYear) } : {}),
        ...(classNo.data !== undefined ? { classNumber: classNo.data } : {}),
      },
    },
    include: {
      student: {
        select: {
          id: true,
          name: true,
          email: true,
          studentProfile: {
            select: { rollNo: true, class: { select: { number: true, section: true } } },
          },
        },
      },
      feeStructure: { select: { classNumber: true, monthYear: true, baseFee: true, dueDate: true } },
      discountPolicy: { select: { id: true, name: true, discountPercent: true } },
    },
    orderBy: { createdAt: 'desc' },
  });

  // Filtered after the fees are brought up to date: "overdue" depends on
  // today's date, so the stored status can't answer it.
  const rule = await getLateRule(schoolId);
  const studentFees = rows
    .map((fee) => withCurrentFee(fee, rule))
    .filter((fee) => !status.data || fee.status === status.data);

  send(res, 200, { studentFees });
}

const applyDiscountSchema = z.object({
  discountPolicyId: z.string().min(1),
});

// PATCH /api/finance/student-fees/:id/discount
export async function applyDiscount(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const parsed = applyDiscountSchema.safeParse(req.body);
  if (!parsed.success) {
    send(res, 400, undefined, 'Invalid discount request');
    return;
  }

  const studentFee = await prisma.studentFee.findFirst({ where: { id: req.params.id, schoolId } });
  if (!studentFee) {
    send(res, 404, undefined, 'Student fee not found');
    return;
  }
  if (toPaisa(studentFee.paidAmount) > 0) {
    send(res, 400, undefined, "A payment is already recorded for this fee, so its discount can't be changed.");
    return;
  }

  const policy = await prisma.discountPolicy.findFirst({
    where: { id: parsed.data.discountPolicyId, schoolId, isActive: true },
  });
  if (!policy) {
    send(res, 404, undefined, 'Discount policy not found');
    return;
  }

  const discountPercent = policy.discountPercent;
  const discountAmount = percentOf(studentFee.baseFee, discountPercent);
  const netPayable = subtractMoney(studentFee.baseFee, discountAmount);
  const totalDue = addMoney(netPayable, studentFee.lateFine);
  const status = feeStatus(0, totalDue, studentFee.dueDate);

  // Only while still unpaid: a payment recorded a moment ago wins.
  const { count } = await prisma.studentFee.updateMany({
    where: { id: studentFee.id, paidAmount: 0 },
    data: {
      discountPolicyId: policy.id,
      discountPercent,
      discountAmount,
      netPayable,
      totalDue,
      status,
    },
  });
  if (count === 0) {
    send(res, 409, undefined, "A payment was just recorded for this fee, so its discount can't be changed.");
    return;
  }
  const updated = withCurrentFee(
    await prisma.studentFee.findUniqueOrThrow({ where: { id: studentFee.id } }),
    await getLateRule(schoolId)
  );

  await auditLog({
    userId: req.user!.userId,
    action: 'FEE_DISCOUNT_APPLIED',
    targetTable: 'StudentFee',
    targetId: updated.id,
    meta: { discountPolicyId: policy.id, discountPercent },
    ip: req.ip,
  });

  send(res, 200, updated);
}

// =================================================================
// 5. Payments
// =================================================================

const recordPaymentSchema = z.object({
  amount: z.number().positive().max(MAX_MONEY),
  paymentDate: dateString.optional(),
  notes: z.string().trim().max(500).optional(),
});

class PaymentConflict extends Error {}

/**
 * Payment date: a calendar day (PKT) from the day the fee was issued up to
 * today. Today means "now"; an earlier day is a backdated entry.
 */
function resolvePaymentDate(
  input: string | undefined,
  issuedAt: Date
): { paymentDate: Date; backdated: boolean } | { error: string } {
  const now = new Date();
  if (!input) return { paymentDate: now, backdated: false };

  const todayKey = pktDateKey(now);
  const chosenKey = parseDateOnly(input)!.toISOString().slice(0, 10);
  if (chosenKey > todayKey) return { error: "Payment date can't be in the future." };
  if (chosenKey < pktDateKey(issuedAt)) return { error: "Payment date can't be before the fee was issued." };
  if (chosenKey === todayKey) return { paymentDate: now, backdated: false };
  return { paymentDate: new Date(`${chosenKey}T12:00:00+05:00`), backdated: true }; // midday PKT of that day
}

// GET /api/finance/payments/:studentFeeId/quote?paymentDate=2026-12-20
// Exactly what recordPayment will ask for on that day (default: today).
export async function getPaymentQuote(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const dateInput = dateString.optional().safeParse(req.query.paymentDate || undefined);
  if (!dateInput.success) {
    send(res, 400, undefined, 'Invalid payment date');
    return;
  }

  const studentFee = await prisma.studentFee.findFirst({ where: { id: req.params.studentFeeId, schoolId } });
  if (!studentFee) {
    send(res, 404, undefined, 'Student fee not found');
    return;
  }

  const resolved = resolvePaymentDate(dateInput.data, studentFee.createdAt);
  if ('error' in resolved) {
    send(res, 400, undefined, resolved.error);
    return;
  }

  const { lateFine, totalDue } = currentFee(studentFee, await getLateRule(schoolId), resolved.paymentDate);
  send(res, 200, {
    netPayable: money(studentFee.netPayable),
    lateFine,
    totalDue,
    paidAmount: money(studentFee.paidAmount),
    remaining: subtractMoney(totalDue, studentFee.paidAmount),
  });
}

/**
 * Next receipt number for the year, e.g. RCP-2026-0042. The counter row is
 * bumped with one atomic INSERT … ON CONFLICT inside the payment
 * transaction (the row stays locked until it commits), so two payments can
 * never get the same number and a rolled-back payment doesn't burn one.
 * The first payment of a year starts after the highest number already used.
 */
async function nextReceiptNumber(tx: Prisma.TransactionClient, year: number): Promise<string> {
  const rows = await tx.$queryRaw<{ last: number }[]>`
    INSERT INTO "ReceiptCounter" ("year", "last")
    VALUES (
      ${year},
      COALESCE((
        SELECT MAX(CAST(SUBSTRING("receiptNumber" FROM '^RCP-[0-9]{4}-([0-9]+)$') AS INTEGER))
        FROM "FeePayment"
        WHERE "receiptNumber" LIKE ${`RCP-${year}-%`}
      ), 0) + 1
    )
    ON CONFLICT ("year") DO UPDATE SET "last" = "ReceiptCounter"."last" + 1
    RETURNING "last"`;
  return `RCP-${year}-${String(rows[0].last).padStart(4, '0')}`;
}

async function paymentResponse(paymentId: string) {
  const payment = await prisma.feePayment.findUniqueOrThrow({ where: { id: paymentId } });
  const studentFee = await prisma.studentFee.findUniqueOrThrow({ where: { id: payment.studentFeeId } });
  return { payment, studentFee };
}

// POST /api/finance/payments/:studentFeeId
// Optional header Idempotency-Key: one value per "Record payment" action.
export async function recordPayment(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const parsed = recordPaymentSchema.safeParse(req.body);
  if (!parsed.success) {
    send(res, 400, undefined, 'Invalid payment data');
    return;
  }
  const { amount } = parsed.data;
  const notes = parsed.data.notes || undefined;
  const idempotencyKey = req.get('Idempotency-Key')?.trim().slice(0, 100) || undefined;

  // Same action sent twice (double click, network retry): hand back the
  // payment the first request recorded.
  if (idempotencyKey) {
    const previous = await prisma.feePayment.findUnique({ where: { idempotencyKey } });
    if (previous && previous.schoolId === schoolId && previous.studentFeeId === req.params.studentFeeId) {
      send(res, 200, await paymentResponse(previous.id));
      return;
    }
  }

  const studentFee = await prisma.studentFee.findFirst({
    where: { id: req.params.studentFeeId, schoolId },
  });
  if (!studentFee) {
    send(res, 404, undefined, 'Student fee not found');
    return;
  }
  if (studentFee.status === 'paid') {
    send(res, 409, undefined, 'This fee is already fully paid.');
    return;
  }

  const resolved = resolvePaymentDate(parsed.data.paymentDate, studentFee.createdAt);
  if ('error' in resolved) {
    send(res, 400, undefined, resolved.error);
    return;
  }
  const { paymentDate, backdated } = resolved;
  if (backdated && !notes) {
    // A backdated entry needs a reason and is flagged in the audit log.
    send(res, 400, undefined, 'Add a note explaining why this payment is backdated.');
    return;
  }

  const { lateFine, totalDue } = currentFee(studentFee, await getLateRule(schoolId), paymentDate);

  // Only full settlement is accepted — no partial payments. Validated
  // against the freshly recalculated totalDue (net payable + this payment's
  // late fine), not the possibly-stale value already stored on the record.
  const remaining = subtractMoney(totalDue, studentFee.paidAmount);
  if (toPaisa(amount) !== toPaisa(remaining)) {
    send(res, 400, undefined, `Full payment required. Amount must be exactly PKR ${remaining}`);
    return;
  }

  const paidAmount = addMoney(studentFee.paidAmount, amount);
  const status = feeStatus(paidAmount, totalDue, studentFee.dueDate);
  const year = Number(pktDateKey(paymentDate).slice(0, 4));

  let paymentId: string;
  try {
    paymentId = await prisma.$transaction(async (tx) => {
      // Applies only if nobody has paid this fee since we read it; a second
      // click or a second staff member gets 0 rows and stops here.
      const { count } = await tx.studentFee.updateMany({
        where: { id: studentFee.id, paidAmount: studentFee.paidAmount, status: { not: 'paid' } },
        data: { lateFine, totalDue, paidAmount, status },
      });
      if (count === 0) throw new PaymentConflict();

      const receiptNumber = await nextReceiptNumber(tx, year);
      const payment = await tx.feePayment.create({
        data: {
          studentFeeId: studentFee.id,
          schoolId,
          amount: money(amount),
          paymentDate,
          receiptNumber,
          recordedBy: req.user!.userId,
          notes,
          idempotencyKey,
        },
      });
      return payment.id;
    });
  } catch (err) {
    if ((isUniqueConstraintError(err) || err instanceof PaymentConflict) && idempotencyKey) {
      // The same action raced itself and the other request won (it holds
      // the fee row until it commits, so its payment is visible by now).
      const previous = await prisma.feePayment.findUnique({ where: { idempotencyKey } });
      if (previous && previous.schoolId === schoolId) {
        send(res, 200, await paymentResponse(previous.id));
        return;
      }
    }
    if (err instanceof PaymentConflict) {
      send(res, 409, undefined, 'This fee was just paid. Refresh to see the latest status.');
      return;
    }
    throw err;
  }

  const result = await paymentResponse(paymentId);
  await auditLog({
    userId: req.user!.userId,
    action: 'FEE_PAYMENT_RECORDED',
    targetTable: 'FeePayment',
    targetId: paymentId,
    meta: {
      studentFeeId: studentFee.id,
      amount: money(amount),
      receiptNumber: result.payment.receiptNumber,
      paymentDate: pktDateKey(paymentDate),
      ...(backdated ? { backdated: true, notes } : {}),
    },
    ip: req.ip,
  });

  send(res, 201, result);
}

// GET /api/finance/payments/receipt/:paymentId
export async function getReceipt(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const payment = await prisma.feePayment.findFirst({
    where: { id: req.params.paymentId, schoolId },
    include: {
      studentFee: {
        include: {
          student: {
            select: {
              name: true,
              studentProfile: {
                select: { rollNo: true, class: { select: { number: true, section: true } } },
              },
            },
          },
          feeStructure: { select: { classNumber: true, monthYear: true } },
        },
      },
      recordedByUser: { select: { name: true } },
    },
  });
  if (!payment) {
    send(res, 404, undefined, 'Payment not found');
    return;
  }

  const [settings, school] = await Promise.all([
    prisma.schoolSettings.findUnique({ where: { schoolId } }),
    prisma.school.findUnique({ where: { id: schoolId }, select: { name: true } }),
  ]);
  const profile = payment.studentFee.student.studentProfile;

  send(res, 200, {
    receiptNumber: payment.receiptNumber,
    paymentDate: payment.paymentDate,
    amount: payment.amount,
    notes: payment.notes,
    monthYear: payment.studentFee.feeStructure.monthYear,
    student: {
      name: payment.studentFee.student.name,
      rollNo: profile?.rollNo ?? '—',
      class: profile?.class.number ?? payment.studentFee.feeStructure.classNumber,
      section: profile?.class.section ?? '—',
    },
    studentFee: {
      baseFee: payment.studentFee.baseFee,
      discountPercent: payment.studentFee.discountPercent,
      discountAmount: payment.studentFee.discountAmount,
      netPayable: payment.studentFee.netPayable,
      lateFine: payment.studentFee.lateFine,
      totalDue: payment.studentFee.totalDue,
      paidAmount: payment.studentFee.paidAmount,
      status: payment.studentFee.status,
    },
    school: {
      name: school?.name ?? '',
      address: settings?.address ?? null,
      phone: settings?.phone ?? null,
      invoiceFooterText: settings?.invoiceFooterText ?? null,
      invoicePrefix: settings?.invoicePrefix ?? 'INV',
    },
    recordedByName: payment.recordedByUser.name,
  });
}

// =================================================================
// 6. Finance Stats
// =================================================================

interface ClassStat {
  classNumber: number;
  totalDue: number;
  collected: number;
  pending: number;
}

async function computeStatsForMonth(schoolId: string, monthYear: string, rule: LateRule | null) {
  const rows = await prisma.studentFee.findMany({
    where: { schoolId, feeStructure: { monthYear } },
    select: {
      netPayable: true,
      totalDue: true,
      paidAmount: true,
      lateFine: true,
      status: true,
      dueDate: true,
      feeStructure: { select: { classNumber: true } },
    },
  });
  const studentFees = rows.map((fee) => withCurrentFee(fee, rule));

  let totalDue = 0;
  let totalCollected = 0;
  let overdueCount = 0;
  let totalLateFine = 0;
  const byClassMap = new Map<number, ClassStat>();
  const statusCounts = { paid: 0, partial: 0, unpaid: 0, overdue: 0 };

  // Summed in whole paisa, converted back at the end.
  for (const fee of studentFees) {
    totalDue += toPaisa(fee.totalDue);
    totalCollected += toPaisa(fee.paidAmount);
    totalLateFine += toPaisa(fee.lateFine);
    if (fee.status === 'overdue') overdueCount += 1;
    statusCounts[fee.status] += 1;

    const classNumber = fee.feeStructure.classNumber;
    const bucket = byClassMap.get(classNumber) ?? {
      classNumber,
      totalDue: 0,
      collected: 0,
      pending: 0,
    };
    bucket.totalDue += toPaisa(fee.totalDue);
    bucket.collected += toPaisa(fee.paidAmount);
    bucket.pending += toPaisa(fee.totalDue) - toPaisa(fee.paidAmount);
    byClassMap.set(classNumber, bucket);
  }

  const totalPending = totalDue - totalCollected;
  const collectionRate = totalDue > 0 ? (totalCollected / totalDue) * 100 : 0;
  const byClass = Array.from(byClassMap.values())
    .sort((a, b) => a.classNumber - b.classNumber)
    .map((c) => ({
      ...c,
      totalDue: fromPaisa(c.totalDue),
      collected: fromPaisa(c.collected),
      pending: fromPaisa(c.pending),
    }));

  return {
    totalDue: fromPaisa(totalDue),
    totalCollected: fromPaisa(totalCollected),
    totalPending: fromPaisa(totalPending),
    overdueCount,
    collectionRate,
    totalLateFine: fromPaisa(totalLateFine),
    byClass,
    statusCounts,
  };
}

// GET /api/finance/stats?monthYear=2024-09
export async function getFinanceStats(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const monthYear = String(req.query.monthYear ?? '');
  if (!monthKey.safeParse(monthYear).success) {
    send(res, 400, undefined, MONTH_ERROR);
    return;
  }

  const stats = await computeStatsForMonth(schoolId, monthYear, await getLateRule(schoolId));
  send(res, 200, stats);
}

function lastNMonths(n: number): { monthYear: string; monthLabel: string }[] {
  const months: { monthYear: string; monthLabel: string }[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const start = pktMonthStart(new Date(), -i);
    months.push({
      monthYear: pktMonthKey(start),
      monthLabel: start.toLocaleString('en-US', { month: 'short', timeZone: SCHOOL_TIMEZONE }),
    });
  }
  return months;
}

// GET /api/finance/stats/trend?months=6
export async function getStatsTrend(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const months = Math.min(24, Math.max(1, parseInt(String(req.query.months ?? '6'), 10) || 6));
  const periods = lastNMonths(months);

  const rule = await getLateRule(schoolId);
  const trend = [];
  for (const period of periods) {
    const stats = await computeStatsForMonth(schoolId, period.monthYear, rule);
    trend.push({
      month: period.monthYear,
      monthLabel: period.monthLabel,
      totalDue: stats.totalDue,
      totalCollected: stats.totalCollected,
      totalPending: stats.totalPending,
    });
  }

  send(res, 200, { trend });
}

// GET /api/finance/stats/payment-activity?days=7
export async function getPaymentActivity(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const days = Math.min(30, Math.max(1, parseInt(String(req.query.days ?? '7'), 10) || 7));

  // Whole PKT days: from 00:00 PKT (days - 1) days ago up to the end of today.
  const start = addDays(pktDayStart(), -(days - 1));
  const end = new Date(addDays(pktDayStart(), 1).getTime() - 1);

  const payments = await prisma.feePayment.findMany({
    where: { schoolId, paymentDate: { gte: start, lte: end } },
    select: { paymentDate: true, amount: true },
  });

  // Bucketed by PKT calendar day (a 2 AM PKT payment belongs to that day,
  // not to the previous UTC day).
  const counts = new Map<string, { count: number; paisa: number }>();
  for (let i = 0; i < days; i++) {
    counts.set(pktDateKey(addDays(start, i)), { count: 0, paisa: 0 });
  }
  for (const p of payments) {
    const day = counts.get(pktDateKey(p.paymentDate));
    if (!day) continue;
    day.count += 1;
    day.paisa += toPaisa(p.amount);
  }

  const activity = Array.from(counts.entries()).map(([date, { count, paisa }]) => ({
    date,
    dayLabel: new Date(`${date}T00:00:00Z`).toLocaleString('en-US', { weekday: 'short', timeZone: 'UTC' }),
    count,
    amount: fromPaisa(paisa),
  }));

  send(res, 200, { activity });
}

// GET /api/finance/stats/overdue
export async function getOverdueStudents(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const rows = await prisma.studentFee.findMany({
    where: { schoolId, status: { not: 'paid' }, dueDate: { lt: new Date() } },
    include: {
      student: {
        select: {
          name: true,
          studentProfile: { select: { class: { select: { number: true, section: true } } } },
        },
      },
    },
    orderBy: { dueDate: 'asc' },
  });

  const rule = await getLateRule(schoolId);
  const fees = rows.map((f) => withCurrentFee(f, rule)).filter((f) => f.status === 'overdue');
  const overdue = fees.map((f) => ({
    studentName: f.student.name,
    className: f.student.studentProfile?.class.number ?? null,
    section: f.student.studentProfile?.class.section ?? null,
    totalDue: f.totalDue,
    paidAmount: f.paidAmount,
    dueDate: f.dueDate,
    daysOverdue: daysLate(f.dueDate),
  }));

  send(res, 200, { overdue });
}

// GET /api/finance/stats/recent-payments?limit=10
export async function getRecentPayments(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const limit = Math.min(50, Math.max(1, parseInt(String(req.query.limit ?? '10'), 10) || 10));

  const payments = await prisma.feePayment.findMany({
    where: { schoolId },
    orderBy: { paymentDate: 'desc' },
    take: limit,
    include: { studentFee: { include: { student: { select: { name: true } } } } },
  });

  send(res, 200, {
    payments: payments.map((p) => ({
      studentName: p.studentFee.student.name,
      amount: p.amount,
      paymentDate: p.paymentDate,
      receiptNumber: p.receiptNumber,
    })),
  });
}

// =================================================================
// 7. Finance Reports
// =================================================================

// GET /api/finance/reports
export async function getFinanceReports(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const reports = await prisma.financeReport.findMany({
    where: { schoolId },
    orderBy: { monthYear: 'desc' },
  });

  send(res, 200, { reports });
}

interface ReportStudentRow {
  name: string;
  rollNo: string;
  baseFee: number;
  discount: number;
  netPayable: number;
  lateFine: number;
  totalDue: number;
  paidAmount: number;
  status: FeeStatus;
  lastPaymentDate: string | null;
  receiptNumber: string | null;
}

interface ReportClassGroup {
  classNumber: number;
  section: string;
  totalDue: number;
  totalPaid: number;
  totalPending: number;
  studentCount: number;
  students: ReportStudentRow[];
}

/**
 * Per-student, per-class breakdown for a month — stored as FinanceReport.meta
 * so a generated report stays a frozen snapshot even if fees are edited later.
 */
async function computeReportDetail(
  schoolId: string,
  monthYear: string,
  rule: LateRule | null
): Promise<ReportClassGroup[]> {
  const rows = await prisma.studentFee.findMany({
    where: { schoolId, feeStructure: { monthYear } },
    include: {
      student: {
        select: {
          name: true,
          studentProfile: {
            select: { rollNo: true, class: { select: { number: true, section: true } } },
          },
        },
      },
      feeStructure: { select: { classNumber: true } },
      payments: { orderBy: { paymentDate: 'desc' }, take: 1, select: { paymentDate: true, receiptNumber: true } },
    },
  });

  const studentFees = rows.map((fee) => withCurrentFee(fee, rule));
  const groups = new Map<string, ReportClassGroup>();

  for (const fee of studentFees) {
    const profile = fee.student.studentProfile;
    const classNumber = profile?.class.number ?? fee.feeStructure.classNumber;
    const section = profile?.class.section ?? '—';
    const key = `${classNumber}-${section}`;

    const group = groups.get(key) ?? {
      classNumber,
      section,
      totalDue: 0,
      totalPaid: 0,
      totalPending: 0,
      studentCount: 0,
      students: [],
    };

    const lastPayment = fee.payments[0] ?? null;

    group.totalDue = addMoney(group.totalDue, fee.totalDue);
    group.totalPaid = addMoney(group.totalPaid, fee.paidAmount);
    group.totalPending = addMoney(group.totalPending, subtractMoney(fee.totalDue, fee.paidAmount));
    group.studentCount += 1;
    group.students.push({
      name: fee.student.name,
      rollNo: profile?.rollNo ?? '—',
      baseFee: money(fee.baseFee),
      discount: money(fee.discountAmount),
      netPayable: money(fee.netPayable),
      lateFine: money(fee.lateFine),
      totalDue: money(fee.totalDue),
      paidAmount: money(fee.paidAmount),
      status: fee.status,
      lastPaymentDate: lastPayment ? lastPayment.paymentDate.toISOString() : null,
      receiptNumber: lastPayment ? lastPayment.receiptNumber : null,
    });

    groups.set(key, group);
  }

  return Array.from(groups.values()).sort(
    (a, b) => a.classNumber - b.classNumber || a.section.localeCompare(b.section)
  );
}

const generateReportSchema = z.object({
  monthYear: monthKey,
  // A report that is already submitted is only replaced when asked for.
  replaceSubmitted: z.boolean().optional(),
});

// POST /api/finance/reports/generate
export async function generateFinanceReport(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const parsed = generateReportSchema.safeParse(req.body);
  if (!parsed.success) {
    send(res, 400, undefined, MONTH_ERROR);
    return;
  }
  const { monthYear, replaceSubmitted } = parsed.data;

  const existing = await prisma.financeReport.findUnique({ where: { schoolId_monthYear: { schoolId, monthYear } } });
  if (existing && existing.status !== 'draft' && !replaceSubmitted) {
    send(res, 409, undefined, `The report for ${monthLabel(monthYear)} is already ${existing.status}. Replacing it makes it a draft again.`);
    return;
  }

  const rule = await getLateRule(schoolId);
  const stats = await computeStatsForMonth(schoolId, monthYear, rule);
  const byClass = await computeReportDetail(schoolId, monthYear, rule);
  const meta = { byClass } as unknown as Prisma.InputJsonValue;

  const report = await prisma.financeReport.upsert({
    where: { schoolId_monthYear: { schoolId, monthYear } },
    update: {
      totalDue: stats.totalDue,
      totalPaid: stats.totalCollected,
      totalPending: stats.totalPending,
      totalLateFine: stats.totalLateFine,
      status: 'draft',
      meta,
    },
    create: {
      schoolId,
      monthYear,
      submittedBy: req.user!.userId,
      totalDue: stats.totalDue,
      totalPaid: stats.totalCollected,
      totalPending: stats.totalPending,
      totalLateFine: stats.totalLateFine,
      status: 'draft',
      meta,
    },
  });

  await auditLog({
    userId: req.user!.userId,
    action: 'FINANCE_REPORT_GENERATE',
    targetTable: 'FinanceReport',
    targetId: report.id,
    meta: { monthYear },
    ip: req.ip,
  });

  send(res, 201, report);
}

// PATCH /api/finance/reports/:id/submit
export async function submitFinanceReport(req: AuthRequest, res: Response): Promise<void> {
  const schoolId = requireSchoolId(req, res);
  if (!schoolId) return;

  const existing = await prisma.financeReport.findFirst({ where: { id: req.params.id, schoolId } });
  if (!existing) {
    send(res, 404, undefined, 'Finance report not found');
    return;
  }

  const report = await prisma.financeReport.update({
    where: { id: existing.id },
    data: { status: 'submitted', submittedAt: new Date() },
  });

  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { adminId: true } });
  if (school?.adminId) {
    await prisma.notification.create({
      data: {
        userId: school.adminId,
        type: 'FINANCE_REPORT_SUBMITTED',
        message: `Finance report for ${monthLabel(report.monthYear)} has been submitted for review.`,
      },
    });
  }

  await auditLog({
    userId: req.user!.userId,
    action: 'FINANCE_REPORT_SUBMIT',
    targetTable: 'FinanceReport',
    targetId: report.id,
    ip: req.ip,
  });

  send(res, 200, report);
}
