import {
  acceptanceSummary,
  deliveryBasicsSummary,
  effectiveZoneMode,
  hoursHint,
  krifooAcceptanceFrom,
  krifooAcceptanceIssues,
  krifooAcceptancePayload,
  tierRows,
  websiteAcceptanceFrom,
  websiteAcceptanceIssues,
  websiteAcceptancePayload,
  websiteStatus,
  zoneSummary,
} from '../utils/settingsSummary';

describe('Krifoo app ordering & payments', () => {
  it('reads card payments as off unless the restaurant turned them on (backend default false)', () => {
    expect(krifooAcceptanceFrom({}).cardPayments).toBe(false);
    expect(krifooAcceptanceFrom({ acceptsOnlineOrders: true }).cardPayments).toBe(true);
    // the other switches default to on, as in the Restaurant model
    expect(krifooAcceptanceFrom({}).acceptsCashOnDelivery).toBe(true);
  });

  it('flags an order type customers could not pay for', () => {
    const a = krifooAcceptanceFrom({ acceptsOnlineOrders: false, acceptsCashOnDelivery: false, acceptsPayAtCounter: true });
    const issues = krifooAcceptanceIssues(a);
    expect(issues.delivery).toMatch(/no way to pay for delivery/);
    expect(issues.pickup).toBeUndefined();
  });

  it('card for delivery only counts when card payments are on overall', () => {
    const a = krifooAcceptanceFrom({ acceptsOnlineOrders: false, acceptsOnlineDelivery: true, acceptsCashOnDelivery: false });
    expect(krifooAcceptanceIssues(a).delivery).toBeDefined();
    expect(krifooAcceptanceIssues({ ...a, cardPayments: true }).delivery).toBeUndefined();
  });

  it('no issue for an order type that is switched off', () => {
    const a = krifooAcceptanceFrom({ acceptsDelivery: false, acceptsCashOnDelivery: false });
    expect(krifooAcceptanceIssues(a).delivery).toBeUndefined();
  });

  it('sends the card switch as acceptsOnlineOrders', () => {
    const payload = krifooAcceptancePayload(krifooAcceptanceFrom({ acceptsOnlineOrders: true }));
    expect(payload.acceptsOnlineOrders).toBe(true);
    expect(payload).not.toHaveProperty('cardPayments');
  });

  it('summarises what customers can do', () => {
    expect(acceptanceSummary(krifooAcceptanceFrom({ acceptsOnlineOrders: true }))).toBe('Delivery & pickup · Card and cash');
    expect(acceptanceSummary(krifooAcceptanceFrom({ acceptsDelivery: false }))).toBe('Pickup only · Cash only');
    expect(acceptanceSummary(krifooAcceptanceFrom({ acceptsDelivery: false, acceptsPickup: false }))).toBe(
      'Not taking delivery or pickup orders'
    );
  });
});

describe('Website ordering & payments', () => {
  it('reads delivery/pickup from the top-level fields checkout uses', () => {
    const w = websiteAcceptanceFrom({ externalAcceptsDelivery: false, externalPaymentSettings: { acceptsPayAtCounter: false } });
    expect(w.acceptsDelivery).toBe(false);
    expect(w.acceptsPickup).toBe(true);
    expect(w.acceptsPayAtCounter).toBe(false);
  });

  it('saves delivery/pickup as externalAcceptsDelivery/externalAcceptsPickup, payments in externalPaymentSettings', () => {
    const payload = websiteAcceptancePayload(websiteAcceptanceFrom({ externalAcceptsPickup: false }));
    expect(payload.externalAcceptsDelivery).toBe(true);
    expect(payload.externalAcceptsPickup).toBe(false);
    expect(payload.externalPaymentSettings).toEqual({
      acceptsOnlineDelivery: true,
      acceptsCashOnDelivery: true,
      acceptsOnlinePickup: true,
      acceptsPayAtCounter: true,
    });
  });

  it('flags website pickup with no payment method', () => {
    const w = websiteAcceptanceFrom({ externalPaymentSettings: { acceptsOnlinePickup: false, acceptsPayAtCounter: false } });
    expect(websiteAcceptanceIssues(w).pickup).toBeDefined();
  });

  it('shows website status', () => {
    expect(websiteStatus({}).label).toBe('NOT SET UP');
    expect(websiteStatus({ externalWebsiteSettings: { domain: 'a.co.uk', isPublished: true } }).label).toBe('LIVE');
    expect(websiteStatus({ externalWebsiteSettings: { subdomain: 'a', isPublished: false } }).label).toBe('HIDDEN');
  });
});

describe('Delivery summaries', () => {
  it('uses the same zone mode fallback as the backend', () => {
    expect(effectiveZoneMode({})).toBe('RADIUS');
    expect(effectiveZoneMode({ allowedPostalCodes: ['CB1'] })).toBe('RADIUS_AND_POSTCODE');
    expect(effectiveZoneMode({ deliveryZoneMode: 'POSTCODE', allowedPostalCodes: [] })).toBe('POSTCODE');
  });

  it('summarises the delivery area', () => {
    expect(zoneSummary({})).toBe('Distance only · 5 mi');
    expect(zoneSummary({ deliveryZoneMode: 'POSTCODE', allowedPostalCodes: ['CB1'] })).toBe('Postcodes only · 1 postcode');
    expect(zoneSummary({ deliveryZoneMode: 'RADIUS_OR_POSTCODE', deliverySettings: { normalDeliveryDistance: 3.5 }, allowedPostalCodes: ['CB1', 'CB2'] })).toBe(
      'Distance or postcode · 3.5 mi + 2 postcodes'
    );
  });

  it('summarises delivery time and minimum order', () => {
    expect(deliveryBasicsSummary({ defaultDeliveryTime: 45, deliverySettings: { minOrderValue: 10 } })).toBe('45 min · £10 minimum order');
    expect(deliveryBasicsSummary({})).toBe('30 min · No minimum order');
  });


  it('lists Krifoo charge tiers nearest first', () => {
    expect(tierRows([{ maxDistance: 4, charge: 4 }, { maxDistance: 2, charge: 0 }])).toEqual([
      { label: 'Up to 2 mi', fee: 'Free' },
      { label: '2 mi to 4 mi', fee: '£4.00' },
    ]);
  });
});

describe('Opening hours hints', () => {
  it('spots a closing time that was probably meant to be PM', () => {
    expect(hoursHint({ isOpen: true, openTime: '00:00', closeTime: '11:59' })).toMatch(/11:59 PM/);
  });
  it('explains overnight hours', () => {
    expect(hoursHint({ isOpen: true, openTime: '18:00', closeTime: '02:00' })).toMatch(/after midnight/);
  });
  it('stays quiet for normal or closed days', () => {
    expect(hoursHint({ isOpen: true, openTime: '09:00', closeTime: '22:00' })).toBeNull();
    expect(hoursHint({ isOpen: false, openTime: '00:00', closeTime: '11:59' })).toBeNull();
  });
});
