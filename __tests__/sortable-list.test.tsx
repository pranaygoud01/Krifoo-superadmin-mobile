/** Smoke test: the real drag list renders its rows and handles (dragging itself needs a device). */
import React from 'react';
import { Text } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { SortableList } from '../components/ui/SortableList';

jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Medium: 'm' } }));

it('renders every row with a drag handle', async () => {
  const data = [{ id: 'a', name: 'Biryani' }, { id: 'b', name: 'Wraps' }];
  await render(
    <SortableList
      data={data}
      keyOf={(d) => d.id}
      rowHeight={72}
      onReorder={jest.fn()}
      header={<Text>Header</Text>}
      handleLabel={(d) => `Drag ${d.name}`}
      renderItem={(d, { index, handle }) => (
        <>
          {handle}
          <Text>{`${index + 1}. ${d.name}`}</Text>
        </>
      )}
    />
  );
  expect(screen.getByText('Header')).toBeTruthy();
  expect(screen.getByText('1. Biryani')).toBeTruthy();
  expect(screen.getByText('2. Wraps')).toBeTruthy();
  expect(screen.getByLabelText('Drag Wraps')).toBeTruthy();
});
