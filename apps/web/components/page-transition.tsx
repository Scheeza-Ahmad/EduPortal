import { ReactNode } from 'react';

/** Used as template.tsx by every portal: Next.js mounts it again for each
 * page, so the content fades in while the sidebar and header stay still. */
export default function PageTransition({ children }: { children: ReactNode }) {
  return <div className="page-in">{children}</div>;
}
