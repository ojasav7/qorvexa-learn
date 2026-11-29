/** Money is handled in integer minor units; never floats in storage. */
export function applyPercentOff(amountCents: number, percentOff: number): number {
  const pct = Math.max(0, Math.min(100, percentOff));
  return Math.max(0, Math.round(amountCents - (amountCents * pct) / 100));
}

export function refundAmount(paidCents: number, alreadyRefundedCents = 0): number {
  const remaining = Math.max(0, paidCents - alreadyRefundedCents);
  return remaining;
}

export function formatMinor(amountCents: number, currency = "USD", locale = "en-US"): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(amountCents / 100);
}

/** Entitlement follows the payment ledger, never a client flag. */
export function entitlementActive(payments: { status: string }[]): boolean {
  return payments.some((p) => p.status === "paid");
}
