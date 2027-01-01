'use client';

import { useEffect } from 'react';
import { API_BASE_URL } from '@/lib/api-url';

const PING_INTERVAL_MS = 5 * 60 * 1000;

/** Pings the backend every 5 minutes so a quiet session doesn't hit a
 * cold start on the next real request. Renders nothing. */
export function KeepAlive() {
  useEffect(() => {
    const ping = () => {
      fetch(`${API_BASE_URL}/api/ping`).catch(() => {
        // Non-fatal — just a warm-up ping.
      });
    };
    ping();
    const interval = setInterval(ping, PING_INTERVAL_MS);
    return () => clearInterval(interval);
  }, []);

  return null;
}
