'use client';

import { useEffect, useState } from 'react';
import { AxiosError } from 'axios';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Loading } from '@/components/shared/Loading';
import { formatDateTime } from '@/lib/dates';

interface BackupEntry {
  id: string;
  userId: string;
  createdAt: string;
  user: { name: string } | null;
  meta: { fileName?: string; publicId?: string; bytes?: number; trigger?: string } | null;
}

interface BackupResult {
  fileName: string;
  bytes: number;
  totalRows: number;
  downloadUrl: string;
}

function formatBytes(n?: number): string {
  if (!n) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export default function BackupPage() {
  const [history, setHistory] = useState<BackupEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [triggering, setTriggering] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [lastBackup, setLastBackup] = useState<BackupResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadHistory(quiet = false) {
    if (!quiet) setLoading(true);
    try {
      const res = await api.get<{
        success: boolean;
        data: { logs: BackupEntry[] };
      }>('/api/super/audit-logs?action=BACKUP&limit=20');
      setHistory(res.data.data.logs);
    } catch {
      setError('Failed to load backup history.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadHistory();
  }, []);

  async function handleTriggerBackup() {
    setTriggering(true);
    setMessage(null);
    setError(null);

    try {
      const res = await api.post<{ success: boolean; data: BackupResult }>('/api/super/backup');
      setLastBackup(res.data.data);
      setMessage(`Backup saved: ${res.data.data.fileName} (${formatBytes(res.data.data.bytes)}, ${res.data.data.totalRows} rows).`);
      await loadHistory(true);
    } catch (err) {
      const axiosErr = err as AxiosError<{ error?: string }>;
      setError(axiosErr.response?.data?.error ?? 'Backup failed. No file was saved.');
    } finally {
      setTriggering(false);
    }
  }

  async function handleDownload(publicId: string) {
    setError(null);
    try {
      const res = await api.get<{ success: boolean; data: { url: string } }>(
        `/api/super/backup/download?publicId=${encodeURIComponent(publicId)}`
      );
      window.location.assign(res.data.data.url);
    } catch {
      setError('Could not get a download link for that backup.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Backup</h1>
        <Button onClick={handleTriggerBackup} disabled={triggering}>
          {triggering ? 'Backing up...' : 'Back up now'}
        </Button>
      </div>

      {message && (
        <p className="text-sm text-success-ink">
          {message}{' '}
          {lastBackup && (
            <a href={lastBackup.downloadUrl} className="underline">
              Download
            </a>
          )}
        </p>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Backup History</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Loading plain />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Triggered By</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>File</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead className="text-right">Download</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-muted-foreground">
                      No backups have run yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  history.map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell className="text-muted-foreground">
                        {entry.user?.name ?? 'Unknown'}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {formatDateTime(entry.createdAt)}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {entry.meta?.fileName ?? 'No file (old report-only backup)'}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{formatBytes(entry.meta?.bytes)}</TableCell>
                      <TableCell className="text-right">
                        {entry.meta?.publicId ? (
                          <Button variant="outline" size="sm" onClick={() => handleDownload(entry.meta!.publicId!)}>
                            Download
                          </Button>
                        ) : (
                          '—'
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
