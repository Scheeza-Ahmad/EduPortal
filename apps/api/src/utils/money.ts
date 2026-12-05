import { Prisma } from '@prisma/client';

/**
 * Money is stored as DECIMAL(12,2) (exact rupees and paisa). Prisma returns
 * those columns as Prisma.Decimal; all arithmetic here is done in whole
 * paisa (integers) so totals never pick up float dust like 0.30000000000000004.
 * API responses still carry plain numbers (see the JSON replacer in index.ts).
 */
export type MoneyLike = number | string | Prisma.Decimal;

/** Whole paisa, e.g. 1250.5 → 125050. */
export function toPaisa(value: MoneyLike): number {
  return Math.round(Number(value) * 100);
}

export function fromPaisa(paisa: number): number {
  return paisa / 100;
}

/** A number rounded to whole paisa. */
export function money(value: MoneyLike): number {
  return fromPaisa(toPaisa(value));
}

export function addMoney(...values: MoneyLike[]): number {
  return fromPaisa(values.reduce<number>((sum, v) => sum + toPaisa(v), 0));
}

/** a - b, exact to the paisa. */
export function subtractMoney(a: MoneyLike, b: MoneyLike): number {
  return fromPaisa(toPaisa(a) - toPaisa(b));
}

/** `percent`% of `amount`, rounded to the paisa. */
export function percentOf(amount: MoneyLike, percent: number): number {
  return fromPaisa(Math.round((toPaisa(amount) * percent) / 100));
}

export function sameMoney(a: MoneyLike, b: MoneyLike): boolean {
  return toPaisa(a) === toPaisa(b);
}

/** For res.json: send Prisma.Decimal values as numbers, not strings. */
export function decimalJsonReplacer(this: unknown, key: string, value: unknown): unknown {
  const raw = (this as Record<string, unknown> | null)?.[key];
  return raw instanceof Prisma.Decimal ? raw.toNumber() : value;
}
