'use client';

import { useEffect, useState } from 'react';
import { formatMonth } from '@/lib/dates';
import { api } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Loading } from '@/components/shared/Loading';
import { ErrorState } from '@/components/shared/ErrorState';
import { EmptyState } from '@/components/shared/EmptyState';

interface FeeRow {
  id: string;
  monthYear: string;
  dueDate: string;
  baseFee: number;
  discountAmount: number;
  netPayable: number;
  lateFine: number;
  totalDue: number;
  paidAmount: number;
  status: 'unpaid' | 'partial' | 'paid' | 'overdue';
}

interface StudentInfo {
  name: string;
  rollNo: string;
  classNumber: number;
  section: string;
}

const STATUS_STYLE: Record<string, string> = {
  paid: 'bg-success-soft text-success-ink',
  partial: 'bg-warning-soft text-warning-ink',
  overdue: 'bg-destructive-soft text-destructive-ink',
  unpaid: 'bg-muted text-muted-foreground',
};

function money(n: number): string {
  return `PKR ${n.toLocaleString()}`;
}

export default function StudentFeesPage() {
  const [schoolName, setSchoolName] = useState('EduPortal School');
  const [student, setStudent] = useState<StudentInfo | null>(null);
  const [fees, setFees] = useState<FeeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ success: boolean; data: { schoolName: string; student: StudentInfo; fees: FeeRow[] } }>(
        '/api/student/fees'
      )
      .then((res) => {
        setSchoolName(res.data.data.schoolName || 'EduPortal School');
        setStudent(res.data.data.student);
        setFees(res.data.data.fees);
      })
      .catch(() => setError('Failed to load fee records.'))
      .finally(() => setLoading(false));
  }, []);

  async function handleDownloadChallan(fee: FeeRow) {
    if (!student) return;
    setDownloadingId(fee.id);
    try {
      // Loaded on demand — @react-pdf/renderer is a heavy PDF-layout engine
      // that has no reason to be in this page's initial bundle.
      const [{ pdf }, { ChallanPdfDocument }] = await Promise.all([
        import('@react-pdf/renderer'),
        import('@/lib/challanPdf'),
      ]);
      const blob = await pdf(
        <ChallanPdfDocument
          schoolName={schoolName}
          student={{
            name: student.name,
            rollNo: student.rollNo,
            classNumber: student.classNumber,
            section: student.section,
          }}
          monthYear={formatMonth(fee.monthYear)}
          dueDate={fee.dueDate}
          baseFee={fee.baseFee}
          discountAmount={fee.discountAmount}
          netPayable={fee.netPayable}
          lateFine={fee.lateFine}
          totalDue={fee.totalDue}
        />
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Challan-${fee.monthYear}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setDownloadingId(null);
    }
  }

  if (loading) return <Loading />;
  if (error) return <ErrorState message={error} />;

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold">My Fees</h1>

      {fees.length === 0 ? (
        <EmptyState title="No fee records yet" hint="Your fee appears here once the school sets it for the month." />
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                <TableHead>Base Fee</TableHead>
                <TableHead>Discount</TableHead>
                <TableHead>Net Payable</TableHead>
                <TableHead>Late Fine</TableHead>
                <TableHead>Total Due</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {fees.map((fee) => (
                <TableRow key={fee.id}>
                  <TableCell className="font-medium">{formatMonth(fee.monthYear)}</TableCell>
                  <TableCell>{money(fee.baseFee)}</TableCell>
                  <TableCell>{money(fee.discountAmount)}</TableCell>
                  <TableCell>{money(fee.netPayable)}</TableCell>
                  <TableCell>{money(fee.lateFine)}</TableCell>
                  <TableCell>{money(fee.totalDue)}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className={STATUS_STYLE[fee.status]}>
                      {fee.status.toUpperCase()}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    {fee.status !== 'paid' && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={downloadingId === fee.id}
                        onClick={() => handleDownloadChallan(fee)}
                      >
                        {downloadingId === fee.id ? 'Preparing...' : 'Download Challan'}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
