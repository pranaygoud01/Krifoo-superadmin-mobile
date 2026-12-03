/** Menu categories: how many menu items (and stores) use each category. */
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';

jest.setTimeout(45000); // first render loads many modules on a cold run

jest.mock('../context/ToastContext', () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
    useSegments: () => [],
    useFocusEffect: (cb: () => void) => React.useEffect(cb, [cb]),
  };
});
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaView: View, SafeAreaProvider: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('expo-image-picker', () => ({}));
jest.mock('../components/ConfirmModal', () => {
  const { Text: MockText } = require('react-native');
  return { ConfirmModal: ({ visible, message }: any) => (visible ? <MockText>{message}</MockText> : null) };
});

const CATEGORIES = [
  { _id: 'c1', categoryName: 'Beef', isActive: true, categoryType: 'food', menuItemCount: 12, availableItemCount: 10, storeCount: 3 },
  { _id: 'c2', categoryName: 'Beers & Cider', isActive: true, categoryType: 'food', menuItemCount: 0, availableItemCount: 0, storeCount: 0 },
  { _id: 'c3', categoryName: 'Biryani', isActive: true, categoryType: 'food', menuItemCount: 40, availableItemCount: 40, storeCount: 9 },
];
jest.mock('../services/category.service', () => ({
  categoryService: { getCategories: jest.fn(async () => ({ success: true, data: CATEGORIES })) },
}));

const names = () => screen.getAllByText(/^(Beef|Beers & Cider|Biryani)$/).map((n: any) => n.props.children);

it('shows each category’s item count and where it is used', async () => {
  const Screen = require('../app/categories').default;
  await render(<Screen />);
  expect(await screen.findByText('12 items', {}, { timeout: 5000 })).toBeTruthy();
  expect(screen.getByText('40 items')).toBeTruthy();
  expect(screen.getByText('0 items')).toBeTruthy();
  expect(screen.getByText('Food · 3 stores · 2 off')).toBeTruthy(); // 2 of Beef’s items switched off
  expect(screen.getByText('Food · 9 stores')).toBeTruthy();
  expect(screen.getByText('Food · Not used yet')).toBeTruthy();
});

it('sorts by most items and filters unused categories', async () => {
  const Screen = require('../app/categories').default;
  await render(<Screen />);
  await screen.findByText('12 items', {}, { timeout: 5000 });
  expect(names()).toEqual(['Beef', 'Beers & Cider', 'Biryani']);

  await fireEvent.press(screen.getByText('A–Z'));
  expect(names()).toEqual(['Biryani', 'Beef', 'Beers & Cider']);

  await fireEvent.press(screen.getByLabelText('Unused categories, 1'));
  expect(names()).toEqual(['Beers & Cider']);
});

it('warns how many items lose the category before deleting it', async () => {
  const Screen = require('../app/categories').default;
  await render(<Screen />);
  await screen.findByText('12 items', {}, { timeout: 5000 });
  await fireEvent.press(screen.getByLabelText('Delete Beef'));
  expect(screen.getByText(/used by 12 items in 3 stores/)).toBeTruthy();
});
