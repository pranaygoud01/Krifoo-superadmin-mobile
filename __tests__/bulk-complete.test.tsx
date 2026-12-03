import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { completionPatch, isCompletable, summarizeSelection, toggleId, UNDO_SECONDS } from '../utils/bulkComplete';
import { UndoBar } from '../components/order/UndoBar';
import { BulkCompleteSheet } from '../components/order/BulkCompleteSheet';

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaView: View, SafeAreaProvider: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});

describe('bulk complete rules (same as the backend)', () => {
  it('only open orders can be completed', () => {
    expect(isCompletable({ status: 'placed' } as any)).toBe(true);
    expect(isCompletable({ status: 'out_for_delivery' } as any)).toBe(true);
    expect(isCompletable({ status: 'delivered' } as any)).toBe(false);
    expect(isCompletable({ status: 'cancelled' } as any)).toBe(false);
  });

  it('new orders are accepted, unpaid cash is marked paid, table cash is left for the bill', () => {
    const p: any = completionPatch({ status: 'placed', acceptanceStatus: 'pending', paymentType: 'cash', paymentStatus: 'pending' });
    expect(p.status).toBe('delivered');
    expect(p.acceptanceStatus).toBe('accepted');
    expect(p.paymentStatus).toBe('paid');
    expect(completionPatch({ status: 'preparing', acceptanceStatus: 'accepted', paymentType: 'card', paymentStatus: 'paid' })).toEqual({ status: 'delivered' });
    expect((completionPatch({ status: 'preparing', acceptanceStatus: 'accepted', paymentType: 'cash', paymentStatus: 'pending', table: { sessionId: 's' } }) as any).paymentStatus).toBeUndefined();
  });

  it('summarises a selection for the preview', () => {
    const s = summarizeSelection([
      { status: 'placed', acceptanceStatus: 'pending', paymentType: 'cash', paymentStatus: 'pending', pricing: { totalAmount: 12.5 } },
      { status: 'preparing', acceptanceStatus: 'accepted', paymentType: 'card', paymentStatus: 'paid', totalAmount: 7.25 },
    ]);
    expect(s).toEqual({ count: 2, total: 19.75, newOrders: 1, cashToMarkPaid: 1 });
  });

  it('toggles ids in a selection', () => {
    const a = toggleId(new Set(), 'x');
    expect([...a]).toEqual(['x']);
    expect([...toggleId(a, 'x')]).toEqual([]);
  });
});

describe('UndoBar', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it(`saves after ${UNDO_SECONDS} seconds when not undone`, async () => {
    const onExpire = jest.fn();
    const onUndo = jest.fn();
    await render(<UndoBar visible message="3 orders completed" seconds={UNDO_SECONDS} onUndo={onUndo} onExpire={onExpire} />);
    expect(screen.getByText(`Undo (${UNDO_SECONDS})`)).toBeTruthy();
    await act(async () => {
      jest.advanceTimersByTime(2100);
    });
    expect(screen.getByText('Undo (3)')).toBeTruthy();
    expect(onExpire).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(3200);
    });
    expect(onExpire).toHaveBeenCalledTimes(1);
    expect(onUndo).not.toHaveBeenCalled();
  });

  it('undo stops it from saving', async () => {
    const onExpire = jest.fn();
    const onUndo = jest.fn();
    await render(<UndoBar visible message="3 orders completed" seconds={UNDO_SECONDS} onUndo={onUndo} onExpire={onExpire} />);
    await fireEvent.press(screen.getByText(`Undo (${UNDO_SECONDS})`));
    expect(onUndo).toHaveBeenCalledTimes(1);
    // After undo the parent hides the bar; a late tick must not save
    await act(async () => {
      jest.advanceTimersByTime(6000);
    });
    expect(onExpire).not.toHaveBeenCalled();
  });
});

describe('BulkCompleteSheet', () => {
  it('previews each order and what changes', async () => {
    const onConfirm = jest.fn();
    await render(
      <BulkCompleteSheet
        visible
        rows={[
          { id: '1', label: '#A1', customer: 'Sam', amount: 12.5, fromStatus: 'New', note: 'accepted first, cash marked paid' },
          { id: '2', label: '#A2', customer: 'Lee', amount: 7.25, fromStatus: 'In kitchen' },
        ]}
        summary={{ count: 2, total: 19.75, newOrders: 1, cashToMarkPaid: 1 }}
        onClose={jest.fn()}
        onConfirm={onConfirm}
      />
    );
    expect(screen.getByText('Complete 2 orders?')).toBeTruthy();
    expect(screen.getByText('£19.75 in total')).toBeTruthy();
    expect(screen.getByText(/1 new order is accepted and completed/)).toBeTruthy();
    expect(screen.getByText(/1 cash order is marked paid/)).toBeTruthy();
    expect(screen.getByText(`You’ll have ${UNDO_SECONDS} seconds to undo before anything is saved.`)).toBeTruthy();
    expect(screen.getByText('In kitchen')).toBeTruthy();
    await fireEvent.press(screen.getByText('Complete 2 orders'));
    expect(onConfirm).toHaveBeenCalled();
  });
});
