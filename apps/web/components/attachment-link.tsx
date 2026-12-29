import { Paperclip } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Only web links become clickable: a stored "javascript:" link must never run. */
function isWebLink(url: string): boolean {
  try {
    return ['http:', 'https:'].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}

interface AttachmentLinkProps {
  url: string | null | undefined;
  label?: string;
  className?: string;
}

/** Opens an attached file in a new tab. Shows nothing when there is no usable link. */
export function AttachmentLink({ url, label = 'Open attachment', className }: AttachmentLinkProps) {
  if (!url || !isWebLink(url)) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={cn('inline-flex w-fit items-center gap-1 text-sm text-primary underline underline-offset-2', className)}
    >
      <Paperclip className="h-3.5 w-3.5" aria-hidden />
      {label}
    </a>
  );
}
