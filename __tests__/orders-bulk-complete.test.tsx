/**
 * Orders screen: Select → Complete with preview and Undo.
 * The Undo window is shortened to 1 second here so the test runs quickly.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

jest.setTimeout(30000);

const mockToast = jest.fn();
jest.mock('../context/ToastContext', () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { _id: 'r1', userType: 'owner' } }) }));
jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn() }),
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void) => React.useEffect(cb, [cb]),
    useNavigation: () => ({ addListener: () => () => {}, dispatch: jest.fn() }),
    useSegments: () => [],
  };
});
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaView: View, SafeAreaProvider: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock('../components/OrderDetailModal', () => ({ OrderDetailModal: () => null }));
jest.mock('../components/AssignDeliveryModal', () => ({ AssignDeliveryModal: () => null }));
jest.mock('../components/ConfirmModal', () => ({ ConfirmModal: () => null }));
jest.mock('../components/order/EditExpectedTimeModal', () => ({ EditExpectedTimeModal: () => null }));
jest.mock('../services/thermal-print.service', () => ({
  printThermalReceipt: jest.fn(),
  isAutoPrintEnabled: jest.fn(async () => false),
  getLastPrintJobReport: jest.fn(() => null),
  getOrderScheduleInfo: jest.fn(() => ({ isScheduled: false })),
}));
jest.mock('../services/pos-config.service', () => ({ getPosPrinterConfig: jest.fn(async () => ({})) }));
jest.mock('../utils/bulkComplete', () => ({ ...jest.requireActual('../utils/bulkComplete'), UNDO_SECONDS: 1 }));

const now = new Date().toISOString();
const order = (id: string, num: string, status: string, over: any = {}) => ({
  _id: id,
  orderNumber: num,
  status,
  acceptanceStatus: status === 'placed' ? 'pending' : 'accepted',
  orderType: 'delivery',
  paymentType: 'card',
  paymentStatus: 'paid',
  pricing: { totalAmount: 10 },
  orderedItems: [{ itemName: 'Curry', quantity: 1, price: 10 }],
  customerName: `Customer ${num}`,
  createdAt: now,
  ...over,
});
let mockOrders: any[] = [];
const mockOrderService = {
  fetchAllOrders: jest.fn(async () => ({ success: true, data: mockOrders })),
  bulkCompleteOrders: jest.fn(async (ids: string[]) => ({
    success: true,
    data: { completed: ids.map((id) => ({ ...mockOrders.find((o) => o._id === id), status: 'delivered' })), skipped: [] },
  })),
  getOrderById: jest.fn(),
  updateOrderStatus: jest.fn(),
};
jest.mock('../services/order.service', () => ({ orderService: mockOrderService }));

beforeEach(() => {
  jest.clearAllMocks();
  mockOrders = [
    order('o1', 'K1', 'preparing'),
    order('o2', 'K2', 'confirmed', { paymentType: 'cash', paymentStatus: 'pending' }),
    order('o3', 'N1', 'placed'),
    order('o4', 'D1', 'delivered'),
  ];
});

const openKitchenTab = async () => {
  const Screen = require('../app/(tabs)/orders').default;
  await render(<Screen />);
  await screen.findAllByText('In Kitchen', {}, { timeout: 8000 });
  // The first match is the status tab (the filter sheet has the same label)
  await fireEvent.press(screen.getAllByText('In Kitchen')[0]);
  return screen.findByLabelText('Select orders to complete');
};

it('selects every order in a tab, previews, and saves after the undo window', async () => {
  await fireEvent.press(await openKitchenTab());
  await fireEvent.press(screen.getByLabelText('Select all 2 orders in this tab'));
  expect(screen.getByText('2 of 2 selected')).toBeTruthy();

  expect(screen.getByText('£20.00 total')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Complete 2 orders')); // bottom bar
  expect(screen.getByText('Complete 2 orders?')).toBeTruthy();
  expect(screen.getByText(/1 cash order is marked paid/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Complete 2 orders')); // the sheet's button

  // Moved straight away, nothing sent yet
  expect(screen.getByText('2 orders completed')).toBeTruthy();
  expect(mockOrderService.bulkCompleteOrders).not.toHaveBeenCalled();

  // After the undo window it is saved in one request
  await waitFor(() => expect(mockOrderService.bulkCompleteOrders).toHaveBeenCalledWith(['o1', 'o2']), { timeout: 4000 });
  await waitFor(() => expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Orders completed' })));
});

it('undo puts the orders back and sends nothing', async () => {
  await fireEvent.press(await openKitchenTab());
  await fireEvent.press(screen.getByLabelText('Select order #K1'));
  await fireEvent.press(screen.getByLabelText('Complete 1 order'));
  await fireEvent.press(screen.getByText('Complete 1 order'));
  await fireEvent.press(screen.getByText(/^Undo \(/));

  expect(screen.queryByText('1 order completed')).toBeNull();
  expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Undone' }));
  // Back in the kitchen tab and selectable again
  expect(await screen.findByLabelText('Select orders to complete')).toBeTruthy();
  await new Promise((r) => setTimeout(r, 1500));
  expect(mockOrderService.bulkCompleteOrders).not.toHaveBeenCalled();
});
