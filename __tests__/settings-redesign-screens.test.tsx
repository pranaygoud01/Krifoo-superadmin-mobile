/**
 * Render checks for the redesigned store settings screens with realistic API data:
 * each screen loads, shows the right wording, saves the fields the backend reads, and blocks
 * settings customers couldn't pay with.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();
const mockToast = jest.fn();

jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { _id: 'r1', userType: 'owner' }, logout: jest.fn() }) }));
jest.mock('../context/ToastContext', () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ replace: jest.fn(), push: mockPush, back: jest.fn(), canGoBack: () => true }),
    router: { push: (...a: any[]) => mockPush(...a) },
    useSegments: () => [],
    useLocalSearchParams: () => ({}),
    useNavigation: () => ({ addListener: () => () => {}, dispatch: jest.fn() }),
    useFocusEffect: (cb: () => void) => React.useEffect(cb, [cb]),
  };
});
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaView: View, SafeAreaProvider: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock('../components/ConfirmModal', () => ({ ConfirmModal: () => null }));

const PROFILE = {
  _id: 'r1',
  restaurantName: 'Demo Kitchen',
  restaurantType: 'food_delivery_and_dining',
  address: { city: 'Cambridge' },
  isActive: true,
  stripeAccountStatus: 'active',
  defaultDeliveryTime: 50,
  deliverySettings: { freeDeliveryRadius: 8.5, maxDeliveryRadius: 19, chargePerMile: 1, minOrderValue: 0, normalDeliveryDistance: 5 },
  deliveryZoneMode: null,
  allowedPostalCodes: [],
  acceptsOnlineOrders: true,
  acceptsDelivery: true,
  acceptsPickup: true,
  acceptsOnlineDelivery: true,
  acceptsCashOnDelivery: true,
  acceptsOnlinePickup: true,
  acceptsPayAtCounter: true,
  acceptsDining: true,
  autoApproveOrders: true,
  externalAcceptsDelivery: true,
  externalAcceptsPickup: false,
  externalPaymentSettings: { acceptsOnlineDelivery: true, acceptsCashOnDelivery: true, acceptsOnlinePickup: true, acceptsPayAtCounter: true },
  externalWebsiteSettings: { isPublished: false },
  externalDeliverySettings: { enabled: false },
};

const mockOwner = {
  getRestaurantProfile: jest.fn(async () => ({ success: true, data: PROFILE })),
  updateRestaurantSettings: jest.fn(async (body: any) => ({ success: true, data: { ...PROFILE, ...body } })),
  toggleRestaurantStatus: jest.fn(),
  updateRestaurantProfile: jest.fn(),
  deleteAccount: jest.fn(),
  getRestaurantTimings: jest.fn(async () => ({
    success: true,
    data: {
      timings: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((day) => ({
        day,
        isOpen: true,
        openTime: '00:00',
        closeTime: day === 'monday' ? '11:59' : '23:59',
      })),
    },
  })),
  updateRestaurantTimings: jest.fn(),
};
jest.mock('../services/restaurant-owner.service', () => ({ restaurantOwnerService: mockOwner, STORE_STATUS_CHANGED_EVENT: 'x' }));
jest.mock('../services/restaurant.service', () => ({ restaurantService: {} }));
jest.mock('../services/location.service', () => ({ locationService: { searchAddress: jest.fn() } }));

const ZONES = {
  mode: 'RADIUS',
  modeIsSaved: false,
  normalDeliveryDistance: 0,
  maxDeliveryRadius: 19,
  effective: { normalDeliveryDistance: 5, defaultNormalDeliveryDistance: 5 },
  postcodes: [],
};
let mockZoneData: any = ZONES;
const mockZones = {
  getZones: jest.fn(async () => ({ success: true, data: mockZoneData })),
  getKrifooCharges: jest.fn(async () => ({
    success: true,
    data: { tiers: [{ maxDistance: 2, charge: 2 }, { maxDistance: 5, charge: 5 }], isDefault: true, handlingCharge: 0.5, minOrderValue: 0, defaultDeliveryTime: 50 },
  })),
};
jest.mock('../services/delivery-zones.service', () => {
  const actual = jest.requireActual('../services/delivery-zones.service');
  return { ...actual, deliveryZonesService: mockZones };
});

jest.setTimeout(20000);

beforeEach(() => {
  jest.clearAllMocks();
  mockZoneData = ZONES;
});

it('settings hub groups by channel and shows what each setting is now', async () => {
  const Screen = require('../app/restaurant-settings').default;
  await render(<Screen />);
  expect(await screen.findByText('Krifoo app orders', {}, { timeout: 5000 })).toBeTruthy();
  expect(screen.getByText('Your website')).toBeTruthy();
  expect(screen.getByText('Delivery & pickup · Card and cash')).toBeTruthy();
  expect(screen.getByText('Distance only · 5 mi')).toBeTruthy();
  expect(screen.getByText('50 min · No minimum order')).toBeTruthy();
  expect(screen.getByText('NOT SET UP')).toBeTruthy();
  // Account deletion now lives in Store profile; the hub only keeps Log out
  expect(screen.queryByText('Delete account')).toBeNull();
  expect(screen.getByText('Log out')).toBeTruthy();
  expect(screen.queryByText('Delivery slots')).toBeNull();
});

it('ordering & payments refuses to save delivery with no way to pay', async () => {
  const Screen = require('../app/operation-settings').default;
  await render(<Screen />);
  await screen.findByText('Take delivery orders');
  // Card payments off, then cash on delivery off → nothing left to pay with
  await fireEvent(screen.getByLabelText('Accept card payments'), 'valueChange', false);
  await fireEvent(screen.getByLabelText('Cash on delivery'), 'valueChange', false);
  expect(screen.getByText(/no way to pay for delivery/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Save changes'));
  expect(mockOwner.updateRestaurantSettings).not.toHaveBeenCalled();

  await fireEvent(screen.getByLabelText('Cash on delivery'), 'valueChange', true);
  await fireEvent.press(screen.getByText('Save changes'));
  await waitFor(() => expect(mockOwner.updateRestaurantSettings).toHaveBeenCalled());
  expect(mockOwner.updateRestaurantSettings.mock.calls[0][0]).toMatchObject({ acceptsOnlineOrders: false, acceptsCashOnDelivery: true });
});

it('website screen saves delivery/pickup to the fields checkout reads', async () => {
  const Screen = require('../app/external-website-settings').default;
  await render(<Screen />);
  await screen.findByText('Ordering & payments');
  expect(screen.getByText(/Krifoo’s standard delivery charges/)).toBeTruthy();
  await fireEvent(screen.getByLabelText('Pickup'), 'valueChange', true);
  await fireEvent.press(screen.getByText('Save changes'));
  await waitFor(() => expect(mockOwner.updateRestaurantSettings).toHaveBeenCalled());
  const body = mockOwner.updateRestaurantSettings.mock.calls[0][0];
  expect(body.externalAcceptsPickup).toBe(true);
  expect(body.externalAcceptsDelivery).toBe(true);
  expect(body.externalPaymentSettings).not.toHaveProperty('acceptsPickup');
});

it('delivery time & charges shows real Krifoo charges and only saves fields that matter', async () => {
  const Screen = require('../app/delivery-settings').default;
  await render(<Screen />);
  expect(await screen.findByText('What customers pay')).toBeTruthy();
  expect(screen.getByText('Up to 2 mi')).toBeTruthy();
  expect(screen.getByText('£0.50')).toBeTruthy();
  expect(screen.queryByText('Charge per mile')).toBeNull();
  await fireEvent.press(screen.getByText('£15'));
  await fireEvent.press(screen.getByText('Save changes'));
  await waitFor(() => expect(mockOwner.updateRestaurantSettings).toHaveBeenCalled());
  expect(mockOwner.updateRestaurantSettings.mock.calls[0][0]).toEqual({ defaultDeliveryTime: 50, minOrderValue: 15 });
});

it('delivery area shows the distance bands', async () => {
  const Screen = require('../app/delivery-zones').default;
  await render(<Screen />);
  expect(await screen.findByText('Delivery up to 5 mi')).toBeTruthy();
  expect(screen.queryByText(/slot/i)).toBeNull();
  expect(screen.getByText('No delivery beyond 5 mi')).toBeTruthy();
  expect(screen.getByText('Not saved yet')).toBeTruthy();
});

it('opening hours flags a probable AM/PM slip', async () => {
  const Screen = require('../app/operational-timings').default;
  await render(<Screen />);
  expect(await screen.findByText('Closes at 11:59 AM. Did you mean 11:59 PM?')).toBeTruthy();
  // Tap Monday's hours → day sheet → "End of day" closing time
  await fireEvent.press(screen.getByLabelText('Monday: 12:00 AM to 11:59 AM. Change hours'));
  await fireEvent.press(screen.getByLabelText('Closes at 11:59 AM. Change'));
  await fireEvent.press(screen.getByText('End of day'));
  await fireEvent.press(screen.getByText('Set hours'));
  expect(screen.getByLabelText('Monday: 12:00 AM to 11:59 PM. Change hours')).toBeTruthy();
  expect(screen.queryByText('Closes at 11:59 AM. Did you mean 11:59 PM?')).toBeNull();
  expect(screen.getByText(/^Unsaved/)).toBeTruthy();
});

it('delivery area: one box adds a list of postcodes, explains them, and reports what was skipped', async () => {
  mockZoneData = { ...ZONES, mode: 'RADIUS_OR_POSTCODE', modeIsSaved: true, postcodes: [{ code: 'CB1', type: 'DISTRICT', display: 'CB1' }] };
  const Screen = require('../app/delivery-zones').default;
  await render(<Screen />);
  const box = await screen.findByLabelText('Add postcodes', {}, { timeout: 5000 });

  // Live preview explains a single entry
  await fireEvent.changeText(box, 'cb2');
  expect(screen.getByLabelText('Add postcodes').props.value).toBe('CB2'); // typed lower case, shown in capitals
  expect(screen.getByText(/Every CB2 postcode/)).toBeTruthy();

  // A pasted list: one new full postcode, one already listed, one invalid
  await fireEvent.changeText(box, 'CB2 3AA, cb1, banana');
  await fireEvent.press(screen.getByText('Add 2 postcodes'));
  expect(screen.getByText('Added CB2 3AA. CB1 already on the list. Not a UK postcode: BANANA.')).toBeTruthy();
  expect(screen.getByLabelText('Add postcodes').props.value).toBe('BANANA'); // left to correct, in capitals
  expect(screen.getByText('One postcode')).toBeTruthy(); // CB2 3AA chip
  expect(screen.getByText('Whole district')).toBeTruthy(); // CB1 chip
  expect(screen.getByText('On your list (2)')).toBeTruthy();

  await fireEvent.press(screen.getByLabelText('Remove CB2 3AA'));
  expect(screen.getByText('On your list (1)')).toBeTruthy();
});
