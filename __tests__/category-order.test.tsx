/** Category order: per store type, drag to reorder, Move to sheet, and saving. */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { appliesTo, customerOrder, moveTo } from '../utils/categoryOrder';
import { indexForOffset, movePosition, orderFrom, positionsFrom } from '../utils/sortable';

jest.setTimeout(45000); // first render loads many modules on a cold run

jest.mock('../context/ToastContext', () => ({ useToast: () => ({ showToast: jest.fn() }) }));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
  useNavigation: () => ({ addListener: () => () => {}, dispatch: jest.fn() }),
  useSegments: () => [],
}));
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaView: View, SafeAreaProvider: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock('expo-image', () => ({ Image: () => null }));
// Touch dragging can't run in Jest: the stand-in "drags" the last row to the top, calling the
// same onReorder a real drop calls.
jest.mock('../components/ui/SortableList', () => {
  const { View, Text } = require('react-native');
  return {
    SortableList: ({ data, keyOf, renderItem, onReorder, header }: any) => (
      <View>
        {header}
        {data.map((item: any, index: number) => (
          <View key={keyOf(item)}>{renderItem(item, { index, handle: <Text>handle</Text>, dragging: false })}</View>
        ))}
        <Text onPress={() => onReorder([keyOf(data[data.length - 1]), ...data.slice(0, -1).map(keyOf)])}>drag-last-to-top</Text>
      </View>
    ),
  };
});

const mockCounts = (food: number, grocery: number) => ({ food, grocery, meat_poultry: 0 });
const mockCats: any[] = [
  { _id: 'sides', categoryName: 'Sides', categoryType: 'food', isActive: true, itemCountsByType: mockCounts(27, 0), sortOrders: {} },
  { _id: 'biryani', categoryName: 'Biryani', categoryType: 'food', isActive: true, itemCountsByType: mockCounts(15, 0), sortOrders: { food: 0 } },
  { _id: 'drinks', categoryName: 'Drinks', categoryType: 'both', isActive: true, itemCountsByType: mockCounts(20, 30), sortOrders: { food: 1, grocery: 1 } },
  { _id: 'veg', categoryName: 'Fresh Veg', categoryType: 'grocery', isActive: true, itemCountsByType: mockCounts(0, 40), sortOrders: { grocery: 0 } },
];
const mockSave = jest.fn(async (_t: string, _ids: string[]) => ({ success: true }));
jest.mock('../services/category.service', () => ({
  categoryService: {
    getCategories: jest.fn(async () => ({ success: true, data: mockCats })),
    saveCategoryOrder: (t: string, ids: string[]) => mockSave(t, ids),
  },
}));

describe('drag maths', () => {
  it('moving a row shifts the rows between', () => {
    const p = positionsFrom(['a', 'b', 'c', 'd']);
    expect(orderFrom(movePosition(p, 'd', 1))).toEqual(['a', 'd', 'b', 'c']);
    expect(orderFrom(movePosition(p, 'a', 2))).toEqual(['b', 'c', 'a', 'd']);
    expect(movePosition(p, 'b', 1)).toBe(p); // no change
  });
  it('the drop index follows the row’s offset, clamped to the list', () => {
    expect(indexForOffset(0, 72, 5)).toBe(0);
    expect(indexForOffset(110, 72, 5)).toBe(2); // past half of the second row
    expect(indexForOffset(-50, 72, 5)).toBe(0);
    expect(indexForOffset(9999, 72, 5)).toBe(4);
  });
});

describe('per store type ordering (same as the backend)', () => {
  it('each store type lists its own categories plus "All stores", in its own order', () => {
    expect(customerOrder(mockCats, 'food').map((c) => c._id)).toEqual(['biryani', 'drinks', 'sides']);
    expect(customerOrder(mockCats, 'grocery').map((c) => c._id)).toEqual(['veg', 'drinks']);
    expect(appliesTo(mockCats[3], 'food')).toBe(false);
  });
  it('moves an item, clamped to the list', () => {
    expect(moveTo(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
  });
});

const order = () => screen.getAllByText(/^(Sides|Biryani|Drinks|Fresh Veg)$/).map((n: any) => n.props.children);

it('drags within a store type, keeps each type separate, and saves only what changed', async () => {
  const Screen = require('../app/category-order').default;
  await render(<Screen />);
  await screen.findByText('Biryani', {}, { timeout: 8000 });
  expect(order()).toEqual(['Biryani', 'Drinks', 'Sides']); // Food

  await fireEvent.press(screen.getByText('drag-last-to-top'));
  expect(order()).toEqual(['Sides', 'Biryani', 'Drinks']);

  // Grocery has its own list and order
  await fireEvent.press(screen.getByText('Grocery'));
  expect(order()).toEqual(['Fresh Veg', 'Drinks']);
  expect(screen.getByText('Food •')).toBeTruthy(); // unsaved Food changes marked

  await fireEvent.press(screen.getByText('Save order'));
  await waitFor(() => expect(mockSave).toHaveBeenCalledTimes(1));
  expect(mockSave).toHaveBeenCalledWith('food', ['sides', 'biryani', 'drinks']);
});

it('moves to the top from the ⋮ sheet', async () => {
  const Screen = require('../app/category-order').default;
  await render(<Screen />);
  await screen.findByText('Biryani', {}, { timeout: 8000 });
  await fireEvent.press(screen.getByLabelText('Sides, position 3. Move to another position'));
  expect(screen.getByText('Food: position 3 of 3')).toBeTruthy();
  await fireEvent.press(screen.getByText('Move to top'));
  expect(order()).toEqual(['Sides', 'Biryani', 'Drinks']);
});
