/** Store profile: business type dropdown and account deletion (moved here from the Settings hub). */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

const mockReplace = jest.fn();
const mockLogout = jest.fn(async () => {});

jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { _id: 'r1', userType: 'owner' }, logout: mockLogout }) }));
jest.mock('../context/ToastContext', () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ replace: mockReplace, push: jest.fn(), back: jest.fn(), canGoBack: () => true }),
    useSegments: () => [],
    useNavigation: () => ({ addListener: () => () => {}, dispatch: jest.fn() }),
    useFocusEffect: (cb: () => void) => React.useEffect(cb, [cb]),
  };
});
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaView: View, SafeAreaProvider: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock('../components/settings/LogoPicker', () => ({ LogoPicker: () => null }));
jest.mock('../components/settings/AddressFinderSheet', () => ({ AddressFinderSheet: () => null }));
jest.mock('../components/ConfirmModal', () => {
  const { Text: MockText } = require('react-native');
  return {
    ConfirmModal: ({ visible, confirmText, onConfirm }: any) =>
      visible ? <MockText onPress={onConfirm}>{`confirm:${confirmText}`}</MockText> : null,
  };
});

const PROFILE = {
  _id: 'r1',
  restaurantName: 'Demo Kitchen',
  ownerFullName: 'Owner Krifoo',
  phoneNumber: '+44 9876543210',
  email: 'owner@example.com',
  restaurantType: 'food_delivery_and_dining',
  address: { shopNo: 'Unit 1', area: 'CB1 2AW', city: 'Cambridge', landmark: 'Mill Rd', coordinates: { coordinates: [0.13651, 52.20054] } },
  orderNotificationEmails: [],
};
const mockOwner = {
  getRestaurantProfile: jest.fn(async () => ({ success: true, data: PROFILE })),
  updateRestaurantProfile: jest.fn(async (body: any) => ({ success: true, data: { ...PROFILE, ...body } })),
  deleteAccount: jest.fn(async () => ({ success: true })),
};
jest.mock('../services/restaurant-owner.service', () => ({ restaurantOwnerService: mockOwner }));

jest.setTimeout(20000);

beforeEach(() => jest.clearAllMocks());

it('shows the business type as a dropdown and changes it from the list', async () => {
  const Screen = require('../app/store-profile').default;
  await render(<Screen />);
  const trigger = await screen.findByLabelText('Business type: Food & Dining', {}, { timeout: 5000 });
  expect(screen.getByText('Delivery, pickup and dine-in')).toBeTruthy();
  // The old card grid is gone: other types only appear once the list is open
  expect(screen.queryByText('Groceries')).toBeNull();

  await fireEvent.press(trigger);
  expect(screen.queryByLabelText('Search…')).toBeNull(); // short list, no search box
  await fireEvent.press(screen.getByText('Groceries'));
  expect(screen.getByLabelText('Business type: Groceries')).toBeTruthy();
  expect(screen.getByText('Dine-in will be turned off')).toBeTruthy();
});

it('deletes the account from Store profile after confirming', async () => {
  const Screen = require('../app/store-profile').default;
  await render(<Screen />);
  await fireEvent.press(await screen.findByText('Delete my account', {}, { timeout: 5000 }));
  expect(mockOwner.deleteAccount).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('confirm:Delete account'));
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/login'));
  expect(mockOwner.deleteAccount).toHaveBeenCalledTimes(1);
  expect(mockLogout).toHaveBeenCalled();
});
