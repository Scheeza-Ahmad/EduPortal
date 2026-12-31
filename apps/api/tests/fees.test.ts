import { prisma } from '../src/utils/prisma';
import { createSchool, day, signIn, storedDay, TestSchool } from './support/school';

const MONTH = '2026-11';
let a: TestSchool;
let finance: Awaited<ReturnType<typeof signIn>>;

beforeAll(async () => {
  a = await createSchool('Fee School');
  finance = await signIn(a.finance);
  // After 5 free days, Rs 100 for every full week.
  await finance.post('/api/finance/setup/late-fee-rule', { gracePeriodDays: 5, finePerPeriod: 100, periodDays: 7 }).expect(200);
  const created = await finance.post('/api/finance/fee-structure', { classNumber: 5, monthYear: MONTH, baseFee: 4999.99, dueDate: day(3) });
  expect([created.status, created.body.data.studentFeesGenerated]).toEqual([201, 2]);
});

interface Fee {
  id: string;
  status: string;
  lateFine: number;
  totalDue: number;
  paidAmount: number;
  student: { id: string };
}

async function feeOf(studentId: string): Promise<Fee> {
  const res = await finance.get(`/api/finance/student-fees?monthYear=${MONTH}`).expect(200);
  return (res.body.data.studentFees as Fee[]).find((fee) => fee.student.id === studentId)!;
}

/** As if the fee had been due `days` ago. */
async function makeLate(days: number): Promise<void> {
  await prisma.studentFee.updateMany({
    where: { schoolId: a.school.id, status: 'unpaid' },
    data: { dueDate: storedDay(-days), createdAt: storedDay(-60) },
  });
}

describe('late fine', () => {
  it.each([
    [0, 'unpaid', 0],
    [1, 'overdue', 0],
    [11, 'overdue', 0],
    [12, 'overdue', 100],
    [20, 'overdue', 200],
  ])('%i days late: %s, fine %i', async (days, status, fine) => {
    await makeLate(days);
    expect(await feeOf(a.student.id)).toMatchObject({ status, lateFine: fine, totalDue: 4999.99 + fine });
  });

  it('is the same on the student page', async () => {
    const res = await (await signIn(a.student)).get('/api/student/fees').expect(200);
    const [fee] = res.body.data.fees;
    expect([fee.status, fee.lateFine, fee.totalDue]).toEqual(['overdue', 200, 5199.99]);
  });
});

describe('payment', () => {
  it('has to be the exact amount', async () => {
    const { id } = await feeOf(a.student.id);
    for (const amount of [4999.99, 0, -5, 5200]) {
      expect([amount, (await finance.post(`/api/finance/payments/${id}`, { amount })).status]).toEqual([amount, 400]);
    }
  });

  it('is recorded once when the button is pressed many times', async () => {
    const { id } = await feeOf(a.student.id);
    const press = () => finance.post(`/api/finance/payments/${id}`, { amount: 5199.99 }).set('Idempotency-Key', `press-${id}`);
    const answers = await Promise.all(Array.from({ length: 6 }, press));
    expect(answers.some((r) => r.status === 201)).toBe(true);
    const payments = await prisma.feePayment.findMany({ where: { studentFeeId: id } });
    expect(payments).toHaveLength(1);
    expect(payments[0].receiptNumber).toMatch(/^RCP-\d{4}-\d{4,}$/);
    expect(await feeOf(a.student.id)).toMatchObject({ status: 'paid', paidAmount: 5199.99 });
  });

  it('cannot be taken twice, and a paid fee stops growing', async () => {
    const { id } = await feeOf(a.student.id);
    expect((await finance.post(`/api/finance/payments/${id}`, { amount: 5199.99 })).status).toBe(409);
    await prisma.studentFee.update({ where: { id }, data: { dueDate: storedDay(-50) } });
    expect(await feeOf(a.student.id)).toMatchObject({ status: 'paid', lateFine: 200, totalDue: 5199.99 });
  });

  it('gives every payment its own receipt number, also at the same moment', async () => {
    const res = await finance.post('/api/finance/fee-structure', { classNumber: 5, monthYear: '2026-10', baseFee: 100, dueDate: day(3) });
    expect(res.status).toBe(201);
    const fees = await prisma.studentFee.findMany({ where: { schoolId: a.school.id, feeStructure: { monthYear: '2026-10' } } });
    const paid = await Promise.all(fees.map((fee) => finance.post(`/api/finance/payments/${fee.id}`, { amount: 100 })));
    expect(paid.map((r) => r.status)).toEqual([201, 201]);
    const receipts = await prisma.feePayment.findMany({ where: { studentFeeId: { in: fees.map((fee) => fee.id) } } });
    expect(new Set(receipts.map((r) => r.receiptNumber)).size).toBe(2);
  });
});

describe('discount', () => {
  it('is exact to the paisa, and refused after payment', async () => {
    const policy = await finance.post('/api/finance/discount-policies', { name: 'Sibling', discountPercent: 33.33 });
    expect(policy.status).toBe(201);
    const discount = (id: string) => finance.patch(`/api/finance/student-fees/${id}/discount`, { discountPolicyId: policy.body.data.id });
    const given = await discount((await feeOf(a.classmate.id)).id);
    expect([given.status, given.body.data.discountAmount, given.body.data.netPayable]).toEqual([200, 1666.5, 3333.49]);
    expect((await discount((await feeOf(a.student.id)).id)).status).toBe(400);
  });
});

describe('month', () => {
  it('can only be billed once, and has to be a month', async () => {
    const bill = (monthYear: string) => finance.post('/api/finance/fee-structure', { classNumber: 5, monthYear, baseFee: 1, dueDate: day(3) });
    expect((await bill(MONTH)).status).toBe(400);
    expect((await bill('2026-13')).status).toBe(400);
  });

  it('adds up', async () => {
    const { totalDue, totalCollected, totalPending } = (await finance.get(`/api/finance/stats?monthYear=${MONTH}`)).body.data;
    expect(totalCollected).toBe(5199.99);
    expect(totalPending).toBeCloseTo(totalDue - totalCollected, 2);
  });
});
