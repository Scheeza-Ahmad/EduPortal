'use client';

import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { Button, ButtonProps } from '@/components/ui/button';

const SHOWN_MS = 1600;

interface SaveButtonProps extends ButtonProps {
  saving: boolean;
  /** Whether the last save worked. */
  saved: boolean;
}

/** Saves something the user stays on: shows a check mark for a moment when it
 * worked. The page still says in words what was saved. */
export function SaveButton({ saving, saved, disabled, children, ...props }: SaveButtonProps) {
  const [justSaved, setJustSaved] = useState(false);
  const wasSaving = useRef(false);

  useEffect(() => {
    const finished = wasSaving.current && !saving;
    wasSaving.current = saving;
    if (!finished || !saved) return;
    setJustSaved(true);
    const timer = setTimeout(() => setJustSaved(false), SHOWN_MS);
    return () => {
      clearTimeout(timer);
      setJustSaved(false);
    };
  }, [saving, saved]);

  return (
    <Button disabled={saving || disabled} {...props}>
      {saving ? (
        'Saving...'
      ) : justSaved ? (
        <>
          <Check className="duration-150 animate-in zoom-in-50" aria-hidden="true" />
          Saved
        </>
      ) : (
        children
      )}
    </Button>
  );
}
