'use client';

import { FormEvent, useEffect, useState } from 'react';
import { AxiosError } from 'axios';
import { api } from '@/lib/api';
import { formatDay, pktTodayKey, formatMonth } from '@/lib/dates';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loading } from '@/components/shared/Loading';
import { ErrorState } from '@/components/shared/ErrorState';

interface DiscountPolicy {
  id: string;
  name: string;
  discountPercent: number;
}

interface StudentFee {
  id: string;
  baseFee: number;
  discountPercent: number;
  discountAmount: number;
  netPayable: number;
  paidAmount: number;
  lateFine: number;
  totalDue: number;
  status: 'unpaid' | 'partial' | 'paid' | 'overdue';
  dueDate: string;
  discountPolicy: { id: string; name: string; discountPercent: number } | null;
  student: {
    id: string;
    name: string;
    email: string;
    studentProfile: { rollNo: string; class: { number: number; section: string } } | null;
  };
  feeStructure: { classNumber: number; monthYear: string; baseFee: number; dueDate: string };
}

interface ReceiptData {
  receiptNumber: string;
  paymentDate: string;
  amount: number;
  monthYear: string;
  student: { name: string; rollNo: string; class: number; section: string };
  studentFee: {
    baseFee: number;
    discountPercent: number;
    discountAmount: number;
    netPayable: number;
    lateFine: number;
    totalDue: number;
    paidAmount: number;
    status: string;
  };
  school: { name: string; address: string | null; phone: string | null; invoiceFooterText: string | null };
  recordedByName: string;
}

const STATUS_VARIANT: Record<StudentFee['status'], 'default' | 'outline' | 'destructive' | 'secondary'> = {
  paid: 'default',
  partial: 'secondary',
  unpaid: 'outline',
  overdue: 'destructive',
};

function getErrorMessage(err: unknown, fallback: string): string {
  const axiosErr = err as AxiosError<{ error?: string }>;
  return axiosErr.response?.data?.error ?? fallback;
}

/** What the server asks for on the chosen payment date. */
interface PaymentQuote {
  netPayable: number;
  lateFine: number;
  totalDue: number;
  paidAmount: number;
  remaining: number;
}

function classLabel(fee: StudentFee): string {
  const p = fee.student.studentProfile;
  return p ? `Class ${p.class.number}-${p.class.section}` : `Class ${fee.feeStructure.classNumber}`;
}

function newIdempotencyKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export default function StudentFeesPage() {
  const [fees, setFees] = useState<StudentFee[]>([]);
  const [policies, setPolicies] = useState<DiscountPolicy[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [monthYear, setMonthYear] = useState('');
  const [status, setStatus] = useState('all');
  const [classNumber, setClassNumber] = useState('all');

  const [discountTarget, setDiscountTarget] = useState<StudentFee | null>(null);
  const [selectedPolicyId, setSelectedPolicyId] = useState('');
  const [discountError, setDiscountError] = useState<string | null>(null);
  const [discountSubmitting, setDiscountSubmitting] = useState(false);

  const [paymentTarget, setPaymentTarget] = useState<StudentFee | null>(null);
  const [paymentForm, setPaymentForm] = useState({ paymentDate: '', notes: '', key: '' });
  const [quote, setQuote] = useState<PaymentQuote | null>(null);
  const [quoteVersion, setQuoteVersion] = useState(0);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);

  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [downloadingReceipt, setDownloadingReceipt] = useState(false);

  async function handleDownloadReceipt() {
    if (!receipt) return;
    setDownloadingReceipt(true);
    try {
      // Loaded on demand — @react-pdf/renderer is a heavy PDF-layout engine
      // that has no reason to be in this page's initial bundle.
      const [{ pdf }, { ReceiptPdfDocument }] = await Promise.all([
        import('@react-pdf/renderer'),
        import('@/lib/receiptPdf'),
      ]);
      const blob = await pdf(<ReceiptPdfDocument {...receipt} monthYear={formatMonth(receipt.monthYear)} />).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Receipt-${receipt.receiptNumber}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setDownloadingReceipt(false);
    }
  }

  async function loadFees(quiet = false) {
    if (!quiet) setLoading(true);
    setError(null);
    try {
      const params: Record<string, string> = {};
      if (monthYear) params.monthYear = monthYear;
      if (status !== 'all') params.status = status;
      if (classNumber !== 'all') params.classNumber = classNumber;
      const res = await api.get<{ success: boolean; data: { studentFees: StudentFee[] } }>(
        '/api/finance/student-fees',
        { params }
      );
      setFees(res.data.data.studentFees);
    } catch {
      setError('Failed to load student fees.');
    } finally {
      setLoading(false);
    }
  }

  async function loadPolicies() {
    try {
      const res = await api.get<{ success: boolean; data: { policies: DiscountPolicy[] } }>(
        '/api/finance/discount-policies'
      );
      setPolicies(res.data.data.policies.filter((p) => 'discountPercent' in p));
    } catch {
      // Non-fatal — the discount dropdown will just be empty.
    }
  }

  useEffect(() => {
    loadFees();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthYear, status, classNumber]);

  useEffect(() => {
    loadPolicies();
  }, []);

  function openDiscountDialog(fee: StudentFee) {
    setDiscountTarget(fee);
    setSelectedPolicyId(fee.discountPolicy?.id ?? '');
    setDiscountError(null);
  }

  async function handleApplyDiscount(e: FormEvent) {
    e.preventDefault();
    if (!discountTarget || !selectedPolicyId) return;
    setDiscountError(null);
    setDiscountSubmitting(true);
    try {
      await api.patch(`/api/finance/student-fees/${discountTarget.id}/discount`, {
        discountPolicyId: selectedPolicyId,
      });
      setDiscountTarget(null);
      await loadFees(true);
    } catch (err) {
      setDiscountError(getErrorMessage(err, 'Failed to apply discount.'));
    } finally {
      setDiscountSubmitting(false);
    }
  }

  function openPaymentDialog(fee: StudentFee) {
    setPaymentTarget(fee);
    // One key per opened dialog: if "Record Payment" is sent twice (double
    // click, flaky network), the server records it only once.
    setPaymentForm({ paymentDate: '', notes: '', key: newIdempotencyKey() });
    setPaymentError(null);
  }

  // The amount comes from the server: the late fine depends on the payment
  // date, so it is asked for again whenever that date changes.
  const paymentTargetId = paymentTarget?.id;
  const { paymentDate } = paymentForm;
  useEffect(() => {
    if (!paymentTargetId) return;
    let cancelled = false;
    setQuote(null);
    api
      .get<{ success: boolean; data: PaymentQuote }>(`/api/finance/payments/${paymentTargetId}/quote`, {
        params: { paymentDate: paymentDate || undefined },
      })
      .then((res) => {
        if (!cancelled) setQuote(res.data.data);
      })
      .catch((err) => {
        if (!cancelled) setPaymentError(getErrorMessage(err, "Couldn't work out the amount. Close this and try again."));
      });
    return () => {
      cancelled = true;
    };
  }, [paymentTargetId, paymentDate, quoteVersion]);

  const todayKey = pktTodayKey();
  const isBackdated = Boolean(paymentForm.paymentDate) && paymentForm.paymentDate < todayKey;

  async function handleRecordPayment(e: FormEvent) {
    e.preventDefault();
    if (!paymentTarget || !quote) return;
    setPaymentError(null);

    if (isBackdated && !paymentForm.notes.trim()) {
      setPaymentError('Add a note explaining why this payment is backdated.');
      return;
    }

    setPaymentSubmitting(true);
    try {
      const paymentRes = await api.post<{ success: boolean; data: { payment: { id: string } } }>(
        `/api/finance/payments/${paymentTarget.id}`,
        {
          amount: quote.remaining,
          paymentDate: paymentForm.paymentDate || undefined,
          notes: paymentForm.notes.trim() || undefined,
        },
        { headers: { 'Idempotency-Key': paymentForm.key } }
      );
      // The receipt endpoint keys off the FeePayment's own id, not the
      // StudentFee id the payment was recorded against — use the id the
      // POST just returned, not paymentTarget.id.
      const paymentId = paymentRes.data.data.payment.id;
      const res = await api.get<{ success: boolean; data: ReceiptData }>(
        `/api/finance/payments/receipt/${paymentId}`
      );
      setPaymentTarget(null);
      setReceipt(res.data.data);
      await loadFees(true);
    } catch (err) {
      setPaymentError(getErrorMessage(err, 'Failed to record payment.'));
      setQuoteVersion((v) => v + 1); // the amount may have changed meanwhile
    } finally {
      setPaymentSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold">Student Fees</h1>

      <div className="flex flex-wrap items-end gap-4">
        <div className="space-y-2">
          <Label htmlFor="month-year">Month/Year</Label>
          <Input id="month-year" type="month" placeholder="2026-09" value={monthYear} onChange={(e) => setMonthYear(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="status">Status</Label>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger id="status" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              <SelectItem value="unpaid">Unpaid</SelectItem>
              <SelectItem value="partial">Partial</SelectItem>
              <SelectItem value="paid">Paid</SelectItem>
              <SelectItem value="overdue">Overdue</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="class">Class</Label>
          <Select value={classNumber} onValueChange={setClassNumber}>
            <SelectTrigger id="class" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                <SelectItem key={n} value={String(n)}>
                  Class {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorState message={error} />
      ) : fees.length === 0 ? (
        <p className="text-sm text-muted-foreground">No student fees found for these filters.</p>
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead>Class</TableHead>
                <TableHead>Month</TableHead>
                <TableHead>Total Due</TableHead>
                <TableHead>Paid</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Discount</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {fees.map((fee) => (
                <TableRow key={fee.id}>
                  <TableCell>
                    <div className="font-medium">{fee.student.name}</div>
                    <div className="text-xs text-muted-foreground">{fee.student.studentProfile?.rollNo}</div>
                  </TableCell>
                  <TableCell>{classLabel(fee)}</TableCell>
                  <TableCell>{formatMonth(fee.feeStructure.monthYear)}</TableCell>
                  <TableCell>
                    PKR {fee.totalDue.toLocaleString()}
                    {fee.lateFine > 0 && (
                      <div className="text-xs text-muted-foreground">
                        incl. late fine PKR {fee.lateFine.toLocaleString()}
                      </div>
                    )}
                  </TableCell>
                  <TableCell>PKR {fee.paidAmount.toLocaleString()}</TableCell>
                  <TableCell>
                    <Badge variant={STATUS_VARIANT[fee.status]}>{fee.status}</Badge>
                  </TableCell>
                  <TableCell>{fee.discountPolicy ? `${fee.discountPolicy.discountPercent}%` : '—'}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openDiscountDialog(fee)}
                        disabled={fee.paidAmount > 0}
                        title={fee.paidAmount > 0 ? "A payment is recorded, so the discount can't be changed" : undefined}
                      >
                        Discount
                      </Button>
                      {fee.status === 'paid' ? (
                        <Badge className="bg-success-soft text-success-ink">Fully Paid</Badge>
                      ) : (
                        <Button size="sm" onClick={() => openPaymentDialog(fee)}>
                          Pay
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Apply discount dialog */}
      <Dialog open={Boolean(discountTarget)} onOpenChange={(open) => !open && setDiscountTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Apply Discount — {discountTarget?.student.name}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleApplyDiscount} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="discount-policy">Discount Policy</Label>
              <Select value={selectedPolicyId} onValueChange={setSelectedPolicyId}>
                <SelectTrigger id="discount-policy">
                  <SelectValue placeholder="Select a policy" />
                </SelectTrigger>
                <SelectContent>
                  {policies.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name} ({p.discountPercent}%)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {policies.length === 0 && (
                <p className="text-xs text-muted-foreground">No discount policies configured yet.</p>
              )}
            </div>
            {discountError && (
              <p className="text-sm text-destructive" role="alert">
                {discountError}
              </p>
            )}
            <DialogFooter>
              <Button type="submit" disabled={discountSubmitting || !selectedPolicyId}>
                {discountSubmitting ? 'Applying...' : 'Apply Discount'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Record payment dialog */}
      <Dialog open={Boolean(paymentTarget)} onOpenChange={(open) => !open && setPaymentTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record Payment — {paymentTarget?.student.name}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleRecordPayment} className="space-y-4">
            <dl className="space-y-1 rounded-md border p-3 text-sm" aria-live="polite">
              {quote ? (
                <>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Fee</dt>
                    <dd>PKR {quote.netPayable.toLocaleString()}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Late fine</dt>
                    <dd>PKR {quote.lateFine.toLocaleString()}</dd>
                  </div>
                  {quote.paidAmount > 0 && (
                    <div className="flex justify-between">
                      <dt className="text-muted-foreground">Already paid</dt>
                      <dd>PKR {quote.paidAmount.toLocaleString()}</dd>
                    </div>
                  )}
                  <div className="flex justify-between border-t pt-1 font-medium">
                    <dt>Amount to collect (full payment)</dt>
                    <dd>PKR {quote.remaining.toLocaleString()}</dd>
                  </div>
                </>
              ) : (
                <div className="text-muted-foreground">
                  <dt className="sr-only">Amount to collect</dt>
                  <dd>{paymentError ? 'Amount not available' : 'Working out the amount...'}</dd>
                </div>
              )}
            </dl>
            <div className="space-y-2">
              <Label htmlFor="payment-date">Payment Date</Label>
              <Input
                id="payment-date"
                type="date"
                max={todayKey}
                value={paymentForm.paymentDate}
                onChange={(e) => {
                  setPaymentError(null);
                  setPaymentForm((f) => ({ ...f, paymentDate: e.target.value }));
                }}
              />
              <p className="text-xs text-muted-foreground">Leave empty for today. An earlier date needs a note.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="payment-notes">{isBackdated ? 'Note (required for a backdated payment)' : 'Notes (optional)'}</Label>
              <Input
                id="payment-notes"
                value={paymentForm.notes}
                onChange={(e) => setPaymentForm((f) => ({ ...f, notes: e.target.value }))}
              />
            </div>
            {paymentError && (
              <p className="text-sm text-destructive" role="alert">
                {paymentError}
              </p>
            )}
            <DialogFooter>
              <Button type="submit" disabled={paymentSubmitting || !quote}>
                {paymentSubmitting ? 'Recording...' : 'Record Payment'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Receipt dialog */}
      <Dialog open={Boolean(receipt)} onOpenChange={(open) => !open && setReceipt(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Payment Receipt</DialogTitle>
          </DialogHeader>
          {receipt && (
            <div className="space-y-3 text-sm">
              <div className="text-center">
                <div className="font-semibold">{receipt.school.name}</div>
                <div className="text-xs text-muted-foreground">Receipt #{receipt.receiptNumber}</div>
              </div>
              <div className="space-y-1 rounded-md border p-3">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Student</span>
                  <span className="font-medium">{receipt.student.name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Class</span>
                  <span>
                    {receipt.student.class} - {receipt.student.section} (Roll No: {receipt.student.rollNo})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Month</span>
                  <span>{formatMonth(receipt.monthYear)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Amount Paid</span>
                  <span className="font-medium">PKR {receipt.amount.toLocaleString()}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Payment Date</span>
                  <span>{formatDay(receipt.paymentDate)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Status</span>
                  <Badge variant={STATUS_VARIANT[receipt.studentFee.status as StudentFee['status']]}>
                    {receipt.studentFee.status}
                  </Badge>
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={!receipt || downloadingReceipt}
              onClick={handleDownloadReceipt}
            >
              {downloadingReceipt ? 'Preparing...' : 'Download Receipt PDF'}
            </Button>
            <Button variant="outline" onClick={() => setReceipt(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
