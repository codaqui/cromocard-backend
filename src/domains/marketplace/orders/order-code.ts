const CODE_DIGITS = 5;

export function formatOrderCode(code: number): string {
  return `#PED-${String(code).padStart(CODE_DIGITS, '0')}`;
}
