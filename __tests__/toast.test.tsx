import React from 'react';
import { Text, TouchableOpacity } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { DEFAULT_DURATION, ToastProvider, useToast, type ToastOptions } from '../context/ToastContext';

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => ({ useSegments: () => ['(tabs)', 'orders'] }));
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(() => Promise.resolve()),
  impactAsync: jest.fn(() => Promise.resolve()),
  NotificationFeedbackType: { Success: 's', Error: 'e', Warning: 'w' },
  ImpactFeedbackStyle: { Light: 'l' },
}));

function Trigger({ options }: { options: ToastOptions }) {
  const { showToast } = useToast();
  return (
    <TouchableOpacity onPress={() => showToast(options)}>
      <Text>show</Text>
    </TouchableOpacity>
  );
}

const show = async (options: ToastOptions) => {
  await render(
    <ToastProvider>
      <Trigger options={options} />
    </ToastProvider>
  );
  await fireEvent.press(screen.getByText('show'));
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('shows the title and message, announced with its type', async () => {
  await show({ type: 'success', title: 'Orders completed', message: '2 orders saved as completed.' });
  expect(screen.getByText('Orders completed')).toBeTruthy();
  expect(screen.getByText('2 orders saved as completed.')).toBeTruthy();
  expect(screen.getByLabelText('Success. Orders completed. 2 orders saved as completed.')).toBeTruthy();
});

it('errors stay longer than successes', async () => {
  expect(DEFAULT_DURATION.error).toBeGreaterThan(DEFAULT_DURATION.success);
  await show({ type: 'error', title: 'Save failed', message: 'Try again.' });
  await act(async () => {
    jest.advanceTimersByTime(DEFAULT_DURATION.success + 100);
  });
  expect(screen.getByText('Save failed')).toBeTruthy(); // still there after a success's time
  await act(async () => {
    jest.advanceTimersByTime(DEFAULT_DURATION.error);
  });
  expect(screen.queryByText('Save failed')).toBeNull();
});

it('tap to dismiss', async () => {
  await show({ type: 'info', message: 'Copied' });
  await fireEvent.press(screen.getByText('Copied'));
  await act(async () => {
    jest.advanceTimersByTime(400);
  });
  expect(screen.queryByText('Copied')).toBeNull();
});

it('runs the action and closes', async () => {
  const onPress = jest.fn();
  await show({ type: 'success', title: 'Order completed', message: '#A1', action: { label: 'Undo', onPress } });
  await fireEvent.press(screen.getByText('Undo'));
  expect(onPress).toHaveBeenCalled();
  await act(async () => {
    jest.advanceTimersByTime(400);
  });
  expect(screen.queryByText('Order completed')).toBeNull();
});
