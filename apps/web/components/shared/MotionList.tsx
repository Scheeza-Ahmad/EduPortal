'use client';

import { HTMLAttributes } from 'react';
import { useListMotion } from '@/lib/useListMotion';

/** A list of cards whose items fade in when added and out when removed.
 * Tables do this by themselves (components/ui/table.tsx). */
export function MotionList(props: HTMLAttributes<HTMLDivElement>) {
  const ref = useListMotion<HTMLDivElement>();
  return <div ref={ref} {...props} />;
}
