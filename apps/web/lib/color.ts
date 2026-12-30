/** Small colour helpers, so a school's own colours stay readable. */

const HEX = /^#[0-9a-fA-F]{6}$/;

function channels(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function mix(hex: string, target: string, amount: number): string {
  const to = channels(target);
  return `#${channels(hex)
    .map((c, i) => Math.round(c + (to[i] - c) * amount).toString(16).padStart(2, '0'))
    .join('')}`;
}

export function isHexColor(value: string | null | undefined): value is string {
  return typeof value === 'string' && HEX.test(value);
}

/** Text colour for use on top of `background`: white, or black where white would be too faint. */
export function textOn(background: string): string {
  return contrast('#ffffff', background) >= 4.5 ? '#ffffff' : '#000000';
}

/** `color`, made darker or lighter until it stands out from `background`; by
 * default enough to be read as text. */
export function readableOn(color: string, background: string, minimum = 4.5): string {
  const target = luminance(background) > 0.4 ? '#000000' : '#ffffff';
  for (let amount = 0; amount < 1; amount += 0.1) {
    const candidate = mix(color, target, amount);
    if (contrast(candidate, background) >= minimum) return candidate;
  }
  return target;
}

/** A darker shade, used for the sidebar when the school hasn't picked one. */
export function darkenColor(hex: string): string {
  return mix(hex, '#000000', 0.45);
}
