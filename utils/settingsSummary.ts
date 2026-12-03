/**
 * Plain-language summaries and checks for the store settings screens.
 * Each rule mirrors what the backend actually enforces (see OD_Mobile_Backend
 * utils/checkoutValidation.js → checkRestaurantSwitches, utils/deliveryZones.js).
 */

export type ZoneModeValue = 'RADIUS' | 'POSTCODE' | 'RADIUS_OR_POSTCODE' | 'RADIUS_AND_POSTCODE';

export const ZONE_MODE_LABEL: Record<ZoneModeValue, string> = {
  RADIUS: 'Distance only',
  POSTCODE: 'Postcodes only',
  RADIUS_OR_POSTCODE: 'Distance or postcode',
  RADIUS_AND_POSTCODE: 'Distance and postcode',
};

/** Default ASAP delivery distance when the restaurant hasn't set one (backend DEFAULT_NORMAL_DELIVERY_MILES). */
export const DEFAULT_NORMAL_MILES = 5;

const MODES = Object.keys(ZONE_MODE_LABEL) as ZoneModeValue[];

/** The zone mode in force: the saved one, else the behaviour older restaurants had (backend effectiveZoneMode). */
export function effectiveZoneMode(r: { deliveryZoneMode?: string | null; allowedPostalCodes?: string[] } | null | undefined): ZoneModeValue {
  if (r?.deliveryZoneMode && MODES.includes(r.deliveryZoneMode as ZoneModeValue)) return r.deliveryZoneMode as ZoneModeValue;
  return (r?.allowedPostalCodes || []).length ? 'RADIUS_AND_POSTCODE' : 'RADIUS';
}

const miles = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} mi`;
const pounds = (n: number) => `£${Number.isInteger(n) ? n : n.toFixed(2)}`;

/** "Distance only · 5 mi", "Postcodes only · 12 postcodes", "Distance or postcode · 5 mi + 3 postcodes" */
export function zoneSummary(r: any): string {
  const mode = effectiveZoneMode(r);
  const normal = Number(r?.deliverySettings?.normalDeliveryDistance) || DEFAULT_NORMAL_MILES;
  const count = (r?.allowedPostalCodes || []).length;
  const pc = `${count} postcode${count === 1 ? '' : 's'}`;
  if (mode === 'RADIUS') return `${ZONE_MODE_LABEL[mode]} · ${miles(normal)}`;
  if (mode === 'POSTCODE') return `${ZONE_MODE_LABEL[mode]} · ${pc}`;
  return `${ZONE_MODE_LABEL[mode]} · ${miles(normal)} + ${pc}`;
}

/** "45 min · £10 minimum order" / "30 min · No minimum order" */
export function deliveryBasicsSummary(r: any): string {
  const time = Number(r?.defaultDeliveryTime) || 30;
  const min = Number(r?.deliverySettings?.minOrderValue) || 0;
  return `${time} min · ${min > 0 ? `${pounds(min)} minimum order` : 'No minimum order'}`;
}

/* ── Ordering & payments ─────────────────────────────────────────────────── */

export type KrifooAcceptance = {
  acceptsDelivery: boolean;
  acceptsPickup: boolean;
  /** Card payments at all (Stripe) — backend field acceptsOnlineOrders */
  cardPayments: boolean;
  acceptsOnlineDelivery: boolean;
  acceptsCashOnDelivery: boolean;
  acceptsOnlinePickup: boolean;
  acceptsPayAtCounter: boolean;
  acceptsDining: boolean;
  autoApproveOrders: boolean;
};

export type WebsiteAcceptance = {
  acceptsDelivery: boolean;
  acceptsPickup: boolean;
  acceptsOnlineDelivery: boolean;
  acceptsCashOnDelivery: boolean;
  acceptsOnlinePickup: boolean;
  acceptsPayAtCounter: boolean;
};

/** Reads the Krifoo app switches with the backend's defaults (acceptsOnlineOrders defaults to off). */
export function krifooAcceptanceFrom(r: any): KrifooAcceptance {
  return {
    acceptsDelivery: r?.acceptsDelivery !== false,
    acceptsPickup: r?.acceptsPickup !== false,
    cardPayments: r?.acceptsOnlineOrders === true,
    acceptsOnlineDelivery: r?.acceptsOnlineDelivery !== false,
    acceptsCashOnDelivery: r?.acceptsCashOnDelivery !== false,
    acceptsOnlinePickup: r?.acceptsOnlinePickup !== false,
    acceptsPayAtCounter: r?.acceptsPayAtCounter !== false,
    acceptsDining: r?.acceptsDining !== false,
    autoApproveOrders: r?.autoApproveOrders === true,
  };
}

/** Website switches: delivery/pickup are top-level fields; payment methods live in externalPaymentSettings. */
export function websiteAcceptanceFrom(r: any): WebsiteAcceptance {
  const eps = r?.externalPaymentSettings || {};
  return {
    acceptsDelivery: r?.externalAcceptsDelivery !== false,
    acceptsPickup: r?.externalAcceptsPickup !== false,
    acceptsOnlineDelivery: eps.acceptsOnlineDelivery !== false,
    acceptsCashOnDelivery: eps.acceptsCashOnDelivery !== false,
    acceptsOnlinePickup: eps.acceptsOnlinePickup !== false,
    acceptsPayAtCounter: eps.acceptsPayAtCounter !== false,
  };
}

export function krifooAcceptancePayload(a: KrifooAcceptance) {
  return {
    acceptsDelivery: a.acceptsDelivery,
    acceptsPickup: a.acceptsPickup,
    acceptsOnlineOrders: a.cardPayments,
    acceptsOnlineDelivery: a.acceptsOnlineDelivery,
    acceptsCashOnDelivery: a.acceptsCashOnDelivery,
    acceptsOnlinePickup: a.acceptsOnlinePickup,
    acceptsPayAtCounter: a.acceptsPayAtCounter,
    acceptsDining: a.acceptsDining,
    autoApproveOrders: a.autoApproveOrders,
  };
}

export function websiteAcceptancePayload(w: WebsiteAcceptance) {
  return {
    externalAcceptsDelivery: w.acceptsDelivery,
    externalAcceptsPickup: w.acceptsPickup,
    externalPaymentSettings: {
      acceptsOnlineDelivery: w.acceptsOnlineDelivery,
      acceptsCashOnDelivery: w.acceptsCashOnDelivery,
      acceptsOnlinePickup: w.acceptsOnlinePickup,
      acceptsPayAtCounter: w.acceptsPayAtCounter,
    },
  };
}

/** Problems that would leave customers unable to pay: { delivery?, pickup? }. */
export function krifooAcceptanceIssues(a: KrifooAcceptance): { delivery?: string; pickup?: string } {
  const issues: { delivery?: string; pickup?: string } = {};
  const cardDelivery = a.cardPayments && a.acceptsOnlineDelivery;
  const cardPickup = a.cardPayments && a.acceptsOnlinePickup;
  if (a.acceptsDelivery && !cardDelivery && !a.acceptsCashOnDelivery) {
    issues.delivery = 'Customers would have no way to pay for delivery. Turn on card or cash, or turn delivery off.';
  }
  if (a.acceptsPickup && !cardPickup && !a.acceptsPayAtCounter) {
    issues.pickup = 'Customers would have no way to pay for pickup. Turn on card or pay at counter, or turn pickup off.';
  }
  return issues;
}

export function websiteAcceptanceIssues(w: WebsiteAcceptance): { delivery?: string; pickup?: string } {
  const issues: { delivery?: string; pickup?: string } = {};
  if (w.acceptsDelivery && !w.acceptsOnlineDelivery && !w.acceptsCashOnDelivery) {
    issues.delivery = 'Website customers would have no way to pay for delivery.';
  }
  if (w.acceptsPickup && !w.acceptsOnlinePickup && !w.acceptsPayAtCounter) {
    issues.pickup = 'Website customers would have no way to pay for pickup.';
  }
  return issues;
}

/** "Delivery & pickup · Card and cash", "Pickup only · Cash only", "Not taking delivery or pickup" */
export function acceptanceSummary(a: KrifooAcceptance): string {
  const modes =
    a.acceptsDelivery && a.acceptsPickup ? 'Delivery & pickup' : a.acceptsDelivery ? 'Delivery only' : a.acceptsPickup ? 'Pickup only' : '';
  if (!modes) return 'Not taking delivery or pickup orders';
  const card = a.cardPayments && ((a.acceptsDelivery && a.acceptsOnlineDelivery) || (a.acceptsPickup && a.acceptsOnlinePickup));
  const cash = (a.acceptsDelivery && a.acceptsCashOnDelivery) || (a.acceptsPickup && a.acceptsPayAtCounter);
  const pay = card && cash ? 'Card and cash' : card ? 'Card only' : cash ? 'Cash only' : 'No payment method';
  return `${modes} · ${pay}`;
}

/* ── Website ─────────────────────────────────────────────────────────────── */

export function websiteStatus(r: any): { label: string; tone: 'success' | 'warning' | 'neutral' } {
  const ws = r?.externalWebsiteSettings || {};
  const hasDomain = Boolean(ws.domain || ws.customDomain || ws.subdomain);
  if (!hasDomain) return { label: 'NOT SET UP', tone: 'neutral' };
  return ws.isPublished ? { label: 'LIVE', tone: 'success' } : { label: 'HIDDEN', tone: 'warning' };
}

/* ── Opening hours ───────────────────────────────────────────────────────── */

const toMin = (t: string) => {
  const [h, m] = (t || '0:0').split(':').map(Number);
  return h * 60 + m;
};

/**
 * A gentle hint for hours that are probably a slip, e.g. 12:00 AM – 11:59 AM (meant PM).
 * Returns null when the hours look intentional.
 */
export function hoursHint(day: { isOpen: boolean; openTime: string; closeTime: string }): string | null {
  if (!day.isOpen) return null;
  const open = toMin(day.openTime);
  const close = toMin(day.closeTime);
  if (close === 11 * 60 + 59 && open < close) return 'Closes at 11:59 AM. Did you mean 11:59 PM?';
  if (close < open) return 'Closes after midnight (the next morning).';
  return null;
}

/** Krifoo delivery fee examples from the charge tiers: [{label, fee}] nearest first. */
export function tierRows(tiers: { maxDistance: number; charge: number }[]): { label: string; fee: string }[] {
  const sorted = [...tiers].sort((a, b) => a.maxDistance - b.maxDistance);
  return sorted.map((t, i) => ({
    label: `${i === 0 ? 'Up to' : `${miles(sorted[i - 1].maxDistance)} to`} ${miles(t.maxDistance)}`,
    fee: t.charge === 0 ? 'Free' : `£${t.charge.toFixed(2)}`,
  }));
}
