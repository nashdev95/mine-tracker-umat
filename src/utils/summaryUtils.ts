/**
 * Returns a change severity descriptor based on absolute percentage change.
 */
export function getDescriptor(pct: number): string {
  const abs = Math.abs(pct);
  if (abs < 5) return 'minimal change';
  if (abs <= 15) return 'moderate change';
  return 'significant change';
}

/** 1 ha = 1.4 football fields. */
export function getFootballFields(ha: number): number {
  return Math.round(ha * 1.4);
}

/** 'up' if t2 > t1, 'down' if t1 > t2, 'flat' if equal. */
export function getTrendArrow(t1: number, t2: number): 'up' | 'down' | 'flat' {
  if (t2 > t1) return 'up';
  if (t1 > t2) return 'down';
  return 'flat';
}