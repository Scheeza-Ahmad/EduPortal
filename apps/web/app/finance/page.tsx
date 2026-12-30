'use client';

import { useState } from 'react';
import useSWR from 'swr';
import { cn } from '@/lib/utils';
import { fetcher } from '@/lib/api';
import { formatDay, pktMonthKey, formatMonth } from '@/lib/dates';
import { Recharts } from '@/components/recharts';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ErrorState } from '@/components/shared/ErrorState';
import { StatCard } from '@/components/shared/StatCard';
import { Loading } from '@/components/shared/Loading';
import { TodayPanel, TodayRow } from '@/components/shared/TodayPanel';
import { BreakdownBar } from '@/components/shared/BreakdownBar';
import { CHART, chartAxis, chartGrid, chartLegend, chartTooltip, chartValueAxis } from '@/lib/chartTheme';

// Fix 7 — recharts kept out of the initial bundle; loaded client-side only
// when this dashboard is actually visited.

interface ClassStat {
  classNumber: number;
  totalDue: number;
  collected: number;
  pending: number;
}

interface FinanceStats {
  totalDue: number;
  totalCollected: number;
  totalPending: number;
  overdueCount: number;
  collectionRate: number;
  totalLateFine: number;
  byClass: ClassStat[];
  statusCounts: { paid: number; partial: number; unpaid: number; overdue: number };
}

interface TrendPoint {
  month: string;
  monthLabel: string;
  totalDue: number;
  totalCollected: number;
  totalPending: number;
}

interface ActivityPoint {
  date: string;
  dayLabel: string;
  count: number;
  amount: number;
}

interface OverdueStudent {
  studentName: string;
  className: number | null;
  section: string | null;
  totalDue: number;
  paidAmount: number;
  dueDate: string;
  daysOverdue: number;
}

interface RecentPayment {
  studentName: string;
  amount: number;
  paymentDate: string;
  receiptNumber: string;
}

function money(n: number): string {
  return `PKR ${n.toLocaleString()}`;
}

/** 5000 → "5k", for the axis of a chart. */
function shortMoney(n: number): string {
  return n >= 1000 ? `${Number((n / 1000).toFixed(1))}k` : String(n);
}

/** What came in today, and what is late. */
function Today({ today, overdue }: { today: ActivityPoint | undefined; overdue: OverdueStudent[] }) {
  const count = today?.count ?? 0;
  const owed = overdue.reduce((sum, s) => sum + (s.totalDue - s.paidAmount), 0);
  return (
    <TodayPanel
      title={count === 0 ? 'No payments yet today' : `${money(today?.amount ?? 0)} collected today`}
      summary={count === 0 ? undefined : count === 1 ? 'From 1 payment.' : `From ${count} payments.`}
    >
      <ul>
        <TodayRow href="/finance/student-fees" label="Record a payment" />
        <TodayRow href="/finance/student-fees" label="Overdue fees">
          <span className={overdue.length > 0 ? 'font-medium text-destructive-ink' : 'text-muted-foreground'}>
            {overdue.length === 0 ? 'None' : `${overdue.length} ${overdue.length === 1 ? 'fee' : 'fees'}, ${money(owed)}`}
          </span>
        </TodayRow>
      </ul>
    </TodayPanel>
  );
}

export default function FinanceDashboardPage() {
  const [monthYear, setMonthYear] = useState(pktMonthKey());

  // Fix 3 — SWR: month-dependent stats re-fetch only when monthYear changes
  // (it's part of the cache key); the rest are fetched once and cached.
  const {
    data: stats,
    error,
    isLoading: loading,
    mutate,
  } = useSWR<FinanceStats>(monthYear ? `/api/finance/stats?monthYear=${monthYear}` : null, fetcher);
  const { data: trendData } = useSWR<{ trend: TrendPoint[] }>('/api/finance/stats/trend?months=6', fetcher);
  const { data: activityData } = useSWR<{ activity: ActivityPoint[] }>(
    '/api/finance/stats/payment-activity?days=7',
    fetcher
  );
  const { data: overdueData } = useSWR<{ overdue: OverdueStudent[] }>('/api/finance/stats/overdue', fetcher);
  const { data: recentPaymentsData } = useSWR<{ payments: RecentPayment[] }>(
    '/api/finance/stats/recent-payments?limit=10',
    fetcher
  );

  const trend = trendData?.trend ?? [];
  const activity = activityData?.activity ?? [];
  const overdue = overdueData?.overdue ?? [];
  const recentPayments = recentPaymentsData?.payments ?? [];

  const statusParts = stats
    ? [
        { label: 'Paid', value: stats.statusCounts.paid, color: CHART.good },
        { label: 'Partly paid', value: stats.statusCounts.partial, color: CHART.due },
        { label: 'Unpaid', value: stats.statusCounts.unpaid, color: CHART.neutral },
        { label: 'Overdue', value: stats.statusCounts.overdue, color: CHART.bad },
      ]
    : [];
  const hasFees = statusParts.some((p) => p.value > 0);

  const classChartData = (stats?.byClass ?? []).map((c) => ({
    classLabel: `Class ${c.classNumber}`,
    Collected: c.collected,
    Pending: c.pending,
  }));

  return (
    <div className="space-y-6">
      {activityData ? (
        <Today today={activity[activity.length - 1]} overdue={overdue} />
      ) : (
        <Loading rows={2} />
      )}

      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 className="text-lg font-semibold">Fees in {formatMonth(monthYear)}</h2>
        <div className="space-y-2">
          <Label htmlFor="month-year">Month/Year</Label>
          <Input id="month-year" type="month" required value={monthYear} onChange={(e) => setMonthYear(e.target.value)} placeholder="2026-09" />
        </div>
      </div>

      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorState message="Failed to load finance stats." onRetry={() => mutate()} />
      ) : !stats ? (
        <p className="text-sm text-muted-foreground">No data for this month yet.</p>
      ) : (
        <>
          {/* Row 1 — KPI Cards */}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
            <StatCard label="Total Due" value={money(stats.totalDue)} />
            <StatCard label="Collected" value={money(stats.totalCollected)} tone="good" />
            <StatCard label="Pending" value={money(stats.totalPending)} tone="due" />
            <StatCard label="Collection Rate" value={`${stats.collectionRate.toFixed(1)}%`} />
            <StatCard label="Overdue Students" value={String(stats.overdueCount)} tone="bad" />
            <StatCard label="Late Fines" value={money(stats.totalLateFine)} />
          </div>

          {/* Row 2 — Trend + status */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
            <Card className="lg:col-span-3">
              <CardHeader>
                <CardTitle className="text-base">Collection Trend (Last 6 Months)</CardTitle>
              </CardHeader>
              <CardContent className={cn(trend.some((m) => m.totalDue !== 0) && 'h-72')}>
                {trend.every((m) => m.totalDue === 0) ? (
                  <p className="text-sm text-muted-foreground">No fees in the last 6 months.</p>
                ) : (
                  <Recharts>
                    {({
                      ResponsiveContainer,
                      Bar,
                      BarChart,
                      CartesianGrid,
                      Legend,
                      Tooltip,
                      XAxis,
                      YAxis,
                    }) => (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={trend}>
                          <CartesianGrid {...chartGrid} />
                          <XAxis dataKey="monthLabel" {...chartAxis} />
                          <YAxis {...chartValueAxis} tickFormatter={shortMoney} />
                          <Tooltip {...chartTooltip} formatter={(v: number) => money(v)} />
                          <Legend {...chartLegend} />
                          <Bar dataKey="totalCollected" name="Collected" stackId="fee" fill={CHART.good} stroke="var(--card)" maxBarSize={48} />
                          <Bar
                            dataKey="totalPending"
                            name="Pending"
                            stackId="fee"
                            fill={CHART.due}
                            stroke="var(--card)"
                            radius={[4, 4, 0, 0]}
                            maxBarSize={48}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </Recharts>
                )}
              </CardContent>
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-base">Fee Status</CardTitle>
              </CardHeader>
              <CardContent>
                {!hasFees ? (
                  <p className="text-sm text-muted-foreground">No fee records for this month.</p>
                ) : (
                  <BreakdownBar parts={statusParts} unit="fees" />
                )}
              </CardContent>
            </Card>
          </div>

          {/* Row 3 — Class-wise + Payment Activity */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Collection by Class</CardTitle>
              </CardHeader>
              <CardContent className={cn(classChartData.length > 0 && 'h-72')}>
                {classChartData.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No fee structures for this month.</p>
                ) : (
                  <Recharts>
                    {({
                      ResponsiveContainer,
                      Bar,
                      BarChart,
                      CartesianGrid,
                      Legend,
                      Tooltip,
                      XAxis,
                      YAxis,
                    }) => (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={classChartData}>
                          <CartesianGrid {...chartGrid} />
                          <XAxis dataKey="classLabel" {...chartAxis} />
                          <YAxis {...chartValueAxis} tickFormatter={shortMoney} />
                          <Tooltip {...chartTooltip} formatter={(v: number) => money(v)} />
                          <Legend {...chartLegend} />
                          <Bar dataKey="Collected" stackId="fee" fill={CHART.good} stroke="var(--card)" maxBarSize={48} />
                          <Bar dataKey="Pending" stackId="fee" fill={CHART.due} stroke="var(--card)" radius={[4, 4, 0, 0]} maxBarSize={48} />
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </Recharts>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Payment Activity (Last 7 Days)</CardTitle>
              </CardHeader>
              <CardContent className={cn(activity.some((d) => d.count !== 0) && 'h-72')}>
                {activity.every((d) => d.count === 0) ? (
                  <p className="text-sm text-muted-foreground">No payments in the last 7 days.</p>
                ) : (
                  <Recharts>
                    {({
                      ResponsiveContainer,
                      Bar,
                      BarChart,
                      CartesianGrid,
                      Tooltip,
                      XAxis,
                      YAxis,
                    }) => (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={activity}>
                          <CartesianGrid {...chartGrid} />
                          <XAxis dataKey="dayLabel" {...chartAxis} />
                          <YAxis {...chartValueAxis} allowDecimals={false} />
                          <Tooltip {...chartTooltip} />
                          <Bar dataKey="count" name="Payments" fill={CHART.main} radius={[4, 4, 0, 0]} maxBarSize={48} />
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </Recharts>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Row 4 — Overdue + Recent Payments */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Overdue Fees</CardTitle>
              </CardHeader>
              <CardContent>
                {overdue.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No fee is overdue.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b text-left text-xs text-muted-foreground">
                          <th className="py-1 pr-2">Student</th>
                          <th className="py-1 pr-2">Class</th>
                          <th className="py-1 pr-2">Amount Due</th>
                          <th className="py-1 pr-2">Days Overdue</th>
                        </tr>
                      </thead>
                      <tbody>
                        {overdue.map((s, i) => (
                          <tr
                            key={i}
                            className={`border-b last:border-0 ${s.daysOverdue > 30 ? 'bg-destructive-soft' : ''}`}
                          >
                            <td className="py-1.5 pr-2 font-medium">{s.studentName}</td>
                            <td className="py-1.5 pr-2 text-muted-foreground">
                              {s.className != null ? `Class ${s.className}${s.section ? ` - ${s.section}` : ''}` : '—'}
                            </td>
                            <td className="py-1.5 pr-2">{money(s.totalDue - s.paidAmount)}</td>
                            <td className={`py-1.5 pr-2 ${s.daysOverdue > 30 ? 'font-semibold text-destructive-ink' : ''}`}>
                              {s.daysOverdue}d
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Recent Payments</CardTitle>
              </CardHeader>
              <CardContent>
                {recentPayments.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No payments recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b text-left text-xs text-muted-foreground">
                          <th className="py-1 pr-2">Student</th>
                          <th className="py-1 pr-2">Amount</th>
                          <th className="py-1 pr-2">Date</th>
                          <th className="py-1 pr-2">Receipt</th>
                        </tr>
                      </thead>
                      <tbody>
                        {recentPayments.map((p, i) => (
                          <tr key={i} className="border-b last:border-0">
                            <td className="py-1.5 pr-2 font-medium">{p.studentName}</td>
                            <td className="py-1.5 pr-2 font-medium text-success-ink">{money(p.amount)}</td>
                            <td className="py-1.5 pr-2 text-muted-foreground">
                              {formatDay(p.paymentDate)}
                            </td>
                            <td className="py-1.5 pr-2 text-muted-foreground">{p.receiptNumber}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
