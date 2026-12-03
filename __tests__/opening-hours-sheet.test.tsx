import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { describeHours, dateToTime, format12h, parseTypedTime, timeToDate } from '../utils/timeOfDay';
import { DayHoursSheet } from '../components/settings/DayHoursSheet';

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaView: View, SafeAreaProvider: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
// The native wheel: a stand-in that reports a picked time when pressed
jest.mock('@react-native-community/datetimepicker', () => {
  const { Text: MockText } = require('react-native');
  const Picker = ({ onChange, accessibilityLabel }: any) => (
    <MockText accessibilityLabel={accessibilityLabel} onPress={() => onChange({ type: 'set' }, new Date(2026, 0, 1, 18, 45))}>
      native-wheel
    </MockText>
  );
  return { __esModule: true, default: Picker, DateTimePickerAndroid: { open: jest.fn() } };
});

describe('time helpers', () => {
  it('converts between HH:MM, Dates and 12-hour labels', () => {
    expect(format12h('00:00')).toBe('12:00 AM');
    expect(format12h('23:59')).toBe('11:59 PM');
    expect(dateToTime(timeToDate('07:05'))).toBe('07:05');
  });
  it('reads typed times', () => {
    expect(parseTypedTime('9')).toBe('09:00');
    expect(parseTypedTime('930')).toBe('09:30');
    expect(parseTypedTime('9:30pm')).toBe('21:30');
    expect(parseTypedTime('12am')).toBe('00:00');
    expect(parseTypedTime('25:00')).toBeNull();
  });
  it('describes the length of the day, including overnight hours', () => {
    expect(describeHours('09:00', '22:00').label).toBe('Open 13 h');
    expect(describeHours('09:00', '17:30').label).toBe('Open 8 h 30 min');
    expect(describeHours('00:00', '23:59').label).toBe('Open all day');
    expect(describeHours('18:00', '02:00')).toMatchObject({ overnight: true, label: 'Open 8 h, closes after midnight' });
    expect(describeHours('09:00', '09:00').invalid).toBe(true);
  });
});

describe('DayHoursSheet', () => {
  const base = { visible: true, dayLabel: 'Monday', channelLabel: 'Store hours', openTime: '00:00', closeTime: '11:59', onClose: jest.fn() };

  it('edits opening and closing time with the native wheel and quick picks', async () => {
    const onSave = jest.fn();
    await render(<DayHoursSheet {...base} otherOpenDays={6} onSave={onSave} />);
    expect(screen.getByText('Open 11 h 59 min')).toBeTruthy();

    // Wheel edits the selected time (opening first)
    await fireEvent.press(screen.getByLabelText('Opening time'));
    expect(screen.getByLabelText('Opens at 6:45 PM. Change')).toBeTruthy();

    // Switch to closing and use a quick pick
    await fireEvent.press(screen.getByLabelText('Closes at 11:59 AM. Change'));
    await fireEvent.press(screen.getByText('End of day'));
    await fireEvent(screen.getByLabelText('Use for all open days'), 'valueChange', true);
    await fireEvent.press(screen.getByText('Set for all open days'));
    expect(onSave).toHaveBeenCalledWith({ openTime: '18:45', closeTime: '23:59', applyToAll: true });
  });

  it('blocks saving hours that break a rule', async () => {
    const onSave = jest.fn();
    await render(
      <DayHoursSheet {...base} openTime="09:00" closeTime="23:00" validate={() => 'Must be within store hours (9:00 AM – 10:00 PM).'} onSave={onSave} />
    );
    expect(screen.getByText('Must be within store hours (9:00 AM – 10:00 PM).')).toBeTruthy();
    await fireEvent.press(screen.getByText('Set hours'));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.queryByText('Use for all open days')).toBeNull(); // no other open days given
  });
});
