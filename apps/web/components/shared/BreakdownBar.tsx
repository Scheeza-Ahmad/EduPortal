export interface BreakdownPart {
  label: string;
  value: number;
  /** A CSS colour, normally one of the CHART colours in lib/chartTheme.ts. */
  color: string;
}

/** How a whole splits into parts: one bar, and every part named with its
 * number underneath, so nothing depends on telling colours apart. */
export function BreakdownBar({ parts, unit }: { parts: BreakdownPart[]; unit: string }) {
  const total = parts.reduce((sum, p) => sum + p.value, 0);
  return (
    <div className="space-y-3">
      <div className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        {parts
          .filter((p) => p.value > 0)
          .map((p) => (
            <div
              key={p.label}
              title={`${p.label}: ${p.value} (${Math.round((p.value / total) * 100)}%)`}
              className="min-w-1"
              style={{ flexGrow: p.value, flexBasis: 0, backgroundColor: p.color }}
            />
          ))}
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm" aria-label={`${total} ${unit}`}>
        {parts.map((p) => (
          <li key={p.label} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: p.color }} aria-hidden="true" />
            <span className="text-muted-foreground">{p.label}</span>
            <span className="font-medium">{p.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
