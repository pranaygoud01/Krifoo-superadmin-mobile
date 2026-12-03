import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import {
  deliveryHoursSummary,
  hoursIssues,
  suggestWindow,
  toHoursDays,
  toPayload,
  windowIssue,
} from '../utils/deliveryHours';

const w = (openTime: string, closeTime: string) => ({ openTime, closeTime });
const storeMon = { day: 'monday', isOpen: true, windows: [w('00:00', '23:00')] };

describe('delivery hour rules (same as the backend)', () => {
  it('allows several delivery times inside store hours', () => {
    const day = { day: 'monday', isOpen: true, windows: [w('11:00', '13:00'), w('14:00', '15:30')] };
    expect(hoursIssues([day], [storeMon])).toEqual({});
  });

  it('refuses times outside store hours, overlaps, and equal start/end', () => {
    expect(windowIssue(w('22:00', '23:30'), [], storeMon)).toMatch(/within store hours/);
    expect(windowIssue(w('12:00', '14:30'), [w('14:00', '15:30')], storeMon)).toMatch(/Overlaps 2:00 PM – 3:30 PM/);
    expect(windowIssue(w('12:00', '12:00'), [], storeMon)).toMatch(/same/);
    expect(windowIssue(w('12:00', '13:00'), [], { day: 'monday', isOpen: false, windows: [] })).toMatch(/closed/);
  });

  it('handles a store shift that runs past midnight', () => {
    const lateStore = { day: 'friday', isOpen: true, windows: [w('18:00', '02:00')] };
    expect(windowIssue(w('23:00', '01:30'), [], lateStore)).toBeNull();
    expect(windowIssue(w('01:00', '01:45'), [], lateStore)).toBeNull(); // the after-midnight part
    expect(windowIssue(w('01:00', '03:00'), [], lateStore)).toMatch(/within store hours/);
  });

  it('flags an open day with no times', () => {
    expect(hoursIssues([{ day: 'monday', isOpen: true, windows: [] }], [storeMon]).monday).toMatch(/Add a delivery time/);
  });

  it('reads old single-time records and saves all windows plus the first as openTime/closeTime', () => {
    const days = toHoursDays([{ day: 'monday', isOpen: true, openTime: '10:00', closeTime: '20:00' }]);
    expect(days[0].windows).toEqual([w('10:00', '20:00')]);
    expect(days[1]).toEqual({ day: 'tuesday', isOpen: false, windows: [] });
    const payload = toPayload([{ day: 'monday', isOpen: true, windows: [w('14:00', '15:30'), w('11:00', '13:00')] }]);
    expect(payload[0]).toEqual({ day: 'monday', isOpen: true, openTime: '11:00', closeTime: '13:00', slots: [w('11:00', '13:00'), w('14:00', '15:30')] });
  });

  it('suggests the next free time after the last window', () => {
    expect(suggestWindow({ day: 'monday', isOpen: true, windows: [w('11:00', '13:00')] }, storeMon)).toEqual(w('13:30', '15:30'));
    expect(suggestWindow({ day: 'monday', isOpen: true, windows: [] }, storeMon)).toEqual(w('00:00', '02:00'));
  });

  it('summarises for the Settings row', () => {
    expect(deliveryHoursSummary(false, [])).toBe('Same as store hours');
    expect(deliveryHoursSummary(true, [{ day: 'monday', isOpen: true, windows: [w('11:00', '13:00'), w('14:00', '15:30')] }])).toBe(
      'Own hours · 1 day, up to 2 times a day'
    );
  });
});

/* ── Screen ─────────────────────────────────────────────────────────────── */

jest.setTimeout(20000);

jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { _id: 'r1', userType: 'owner' } }) }));
jest.mock('../context/ToastContext', () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => ({ channel: 'krifoo' }),
  useNavigation: () => ({ addListener: () => () => {}, dispatch: jest.fn() }),
  useSegments: () => [],
}));
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaView: View, SafeAreaProvider: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock('@react-native-community/datetimepicker', () => {
  const { Text: MockText } = require('react-native');
  return { __esModule: true, default: () => <MockText>wheel</MockText>, DateTimePickerAndroid: { open: jest.fn() } };
});

const STORE = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((day) => ({
  day,
  isOpen: day !== 'sunday',
  openTime: '00:00',
  closeTime: '23:00',
}));
const mockOwner = {
  getRestaurantTimings: jest.fn(async () => ({
    success: true,
    data: { timings: STORE, hasCustomDeliveryTimings: false, deliveryTimings: STORE, hasCustomExternalDeliveryTimings: false, externalDeliveryTimings: STORE },
  })),
  updateRestaurantTimings: jest.fn(async () => ({ success: true })),
};
jest.mock('../services/restaurant-owner.service', () => ({ restaurantOwnerService: mockOwner }));
jest.mock('../services/restaurant.service', () => ({ restaurantService: {} }));

it('sets two delivery times on Monday within store hours and saves only the Krifoo app hours', async () => {
  const Screen = require('../app/delivery-hours').default;
  await render(<Screen />);
  await screen.findByText('Same as store hours', {}, { timeout: 5000 });

  // Use own hours, then replace Monday's times with 11:00–13:00 and 14:00–15:30
  await fireEvent(screen.getByLabelText('Same as store hours'), 'valueChange', false);
  expect(screen.getAllByText('Store closed').length).toBe(1); // Sunday
  await fireEvent.press(screen.getByLabelText('Remove 12:00 AM to 11:00 PM on Monday'));
  await fireEvent(screen.getByLabelText('Deliver on Monday'), 'valueChange', true); // turns back on with store hours
  await fireEvent.press(screen.getByLabelText('Monday delivery 12:00 AM to 11:00 PM. Change'));
  await fireEvent.press(screen.getByText('11:00 AM')); // quick opening time
  await fireEvent.press(screen.getByLabelText('Closes at 11:00 PM. Change'));
  await fireEvent.press(screen.getByText('2:00 PM')); // quick closing time → 11:00 AM – 2:00 PM
  await fireEvent.press(screen.getByText('Set hours'));
  expect(screen.getByLabelText('Monday delivery 11:00 AM to 2:00 PM. Change')).toBeTruthy();

  // Add a second time: suggested 2:30 PM – 4:30 PM
  await fireEvent.press(screen.getByLabelText('Add a delivery time on Monday'));
  await fireEvent.press(screen.getByText('Set hours'));
  expect(screen.getByLabelText('Monday delivery 2:30 PM to 4:30 PM. Change')).toBeTruthy();

  await fireEvent.press(screen.getByText('Save changes'));
  await waitFor(() => expect(mockOwner.updateRestaurantTimings).toHaveBeenCalled());
  const body: any = (mockOwner.updateRestaurantTimings.mock.calls as any[])[0][0];
  expect(body.hasCustomDeliveryTimings).toBe(true);
  expect(body.deliveryTimings[0].slots).toEqual([w('11:00', '14:00'), w('14:30', '16:30')]);
  expect(body).not.toHaveProperty('hasCustomExternalDeliveryTimings'); // website hours untouched
  expect(body.timings).toEqual(STORE);
});

it('blocks a delivery time outside store hours in the time sheet', async () => {
  const Screen = require('../app/delivery-hours').default;
  await render(<Screen />);
  await screen.findByText('Same as store hours', {}, { timeout: 5000 });
  await fireEvent(screen.getByLabelText('Same as store hours'), 'valueChange', false);
  await fireEvent.press(screen.getByLabelText('Monday delivery 12:00 AM to 11:00 PM. Change'));
  await fireEvent.press(screen.getByLabelText('Closes at 11:00 PM. Change'));
  await fireEvent.press(screen.getByText('End of day')); // 11:59 PM, store closes 11:00 PM
  expect(screen.getByText(/Must be within store hours/)).toBeTruthy();
});
