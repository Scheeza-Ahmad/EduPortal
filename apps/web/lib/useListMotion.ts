import { useCallback, useRef } from 'react';

const DURATION = 180;
const EASING = 'cubic-bezier(0.2, 0, 0, 1)';
/** More changes than this is a new list (a filter, another page), not an edit. */
const MAX_CHANGES = 3;

/** Where an item was, relative to its list. Offsets, unlike client rects, are
 * not disturbed by an animation that is still running. */
interface Spot {
  top: number;
  left: number;
  width: number;
  height: number;
  cells: number[];
}

export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function measure(list: HTMLElement): Map<HTMLElement, Spot> {
  const spots = new Map<HTMLElement, Spot>();
  for (const item of Array.from(list.children) as HTMLElement[]) {
    const nested = item.offsetParent === list;
    spots.set(item, {
      top: item.offsetTop - (nested ? 0 : list.offsetTop),
      left: item.offsetLeft - (nested ? 0 : list.offsetLeft),
      width: item.offsetWidth,
      height: item.offsetHeight,
      cells: item instanceof HTMLTableRowElement ? Array.from(item.cells, (cell) => cell.offsetWidth) : [],
    });
  }
  return spots;
}

/** React has already taken the item out, so a copy of it fades in its place. */
function fadeOutCopy(list: HTMLElement, item: HTMLElement, spot: Spot): void {
  const box = list.getBoundingClientRect();
  // A wide table scrolls inside its wrapper: the copy must not stick out of it.
  const table = list.closest('table');
  const frame = (table?.parentElement ?? list).getBoundingClientRect();

  const clip = document.createElement('div');
  clip.setAttribute('aria-hidden', 'true');
  clip.dir = getComputedStyle(list).direction;
  clip.style.cssText = `position:fixed;overflow:hidden;pointer-events:none;top:${box.top + spot.top}px;left:${frame.left}px;width:${frame.width}px;height:${spot.height}px`;

  let copy = item.cloneNode(true) as HTMLElement;
  if (table) {
    Array.from((copy as HTMLTableRowElement).cells ?? []).forEach((cell, i) => {
      cell.style.width = `${spot.cells[i]}px`;
    });
    const shell = table.cloneNode(false) as HTMLElement;
    const body = list.cloneNode(false) as HTMLElement;
    shell.style.tableLayout = 'fixed';
    body.append(copy);
    shell.append(body);
    copy = shell;
  }
  copy.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
  copy.style.position = 'absolute';
  copy.style.margin = '0';
  copy.style.left = `${box.left + spot.left - frame.left}px`;
  copy.style.width = `${spot.width}px`;
  clip.append(copy);
  document.body.append(clip);

  const fade = clip.animate([{ opacity: 1 }, { opacity: 0 }], { duration: DURATION, easing: EASING });
  fade.onfinish = fade.oncancel = () => clip.remove();
}

function watch(list: HTMLElement): () => void {
  let before = measure(list);

  const changes = new MutationObserver(() => {
    const after = measure(list);
    const added = Array.from(after.keys()).filter((item) => !before.has(item));
    const removed = Array.from(before.entries()).filter(([item]) => !after.has(item));

    const edited = added.length + removed.length;
    if (edited > 0 && edited <= MAX_CHANGES && !prefersReducedMotion()) {
      const timing = { duration: DURATION, easing: EASING };
      for (const [item, spot] of removed) fadeOutCopy(list, item, spot);
      for (const item of added) {
        item.animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], timing);
      }
      after.forEach((spot, item) => {
        const shift = (before.get(item)?.top ?? spot.top) - spot.top;
        if (shift !== 0) item.animate([{ transform: `translateY(${shift}px)` }, { transform: 'none' }], timing);
      });
    }
    before = after;
  });
  changes.observe(list, { childList: true });

  const resize = new ResizeObserver(() => {
    before = measure(list);
  });
  resize.observe(list);

  return () => {
    changes.disconnect();
    resize.disconnect();
  };
}

/** Put the returned ref on a list: an item that is added fades in, one that is
 * removed fades out, and the others slide to their new place. */
export function useListMotion<T extends HTMLElement>(): (list: T | null) => void {
  const stop = useRef<(() => void) | null>(null);
  return useCallback((list: T | null) => {
    stop.current?.();
    stop.current = list ? watch(list) : null;
  }, []);
}
