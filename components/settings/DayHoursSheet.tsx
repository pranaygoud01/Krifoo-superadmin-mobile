/**
 * Edit one day's opening and closing time together.
 * iOS: native wheel picker inside the sheet. Android: the system clock dialog (tap a time).
 * Web: type the time (e.g. 9:30 or 9:30pm).
 */
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Platform, TextInput, Switch } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Sun, Moon, CircleAlert, Clock } from 'lucide-react-native';
import { BottomSheet } from '../ui/BottomSheet';
import { Colors } from '../../constants/colors';
import { PrimaryButton } from './FormKit';
import { dateToTime, describeHours, format12h, parseTypedTime, timeToDate } from '../../utils/timeOfDay';

type Which = 'openTime' | 'closeTime';

const QUICK: Record<Which, { value: string; label: string }[]> = {
  openTime: [
    { value: '00:00', label: 'Midnight' },
    { value: '07:00', label: '7:00 AM' },
    { value: '09:00', label: '9:00 AM' },
    { value: '11:00', label: '11:00 AM' },
    { value: '12:00', label: '12:00 PM' },
    { value: '17:00', label: '5:00 PM' },
  ],
  closeTime: [
    { value: '14:00', label: '2:00 PM' },
    { value: '21:00', label: '9:00 PM' },
    { value: '22:00', label: '10:00 PM' },
    { value: '23:00', label: '11:00 PM' },
    { value: '23:59', label: 'End of day' },
    { value: '02:00', label: '2:00 AM' },
  ],
};

export function DayHoursSheet({
  visible,
  dayLabel,
  channelLabel,
  openTime,
  closeTime,
  initialField = 'openTime',
  otherOpenDays = 0,
  validate,
  onClose,
  onSave,
}: {
  visible: boolean;
  dayLabel: string;
  channelLabel: string;
  openTime: string;
  closeTime: string;
  initialField?: Which;
  /** Other days that are open in this schedule; shows "Use for all open days" when > 0 */
  otherOpenDays?: number;
  /** Extra rule (e.g. delivery must sit inside store hours); returns a message or null */
  validate?: (openTime: string, closeTime: string) => string | null;
  onClose: () => void;
  onSave: (v: { openTime: string; closeTime: string; applyToAll: boolean }) => void;
}) {
  const [times, setTimes] = useState({ openTime, closeTime });
  const [field, setField] = useState<Which>(initialField);
  const [applyToAll, setApplyToAll] = useState(false);
  const [typed, setTyped] = useState({ openTime: format12h(openTime), closeTime: format12h(closeTime) });

  // Fresh values each time the sheet opens
  useEffect(() => {
    if (!visible) return;
    setTimes({ openTime, closeTime });
    setTyped({ openTime: format12h(openTime), closeTime: format12h(closeTime) });
    setField(initialField);
    setApplyToAll(false);
  }, [visible, openTime, closeTime, initialField]);

  const setTime = (which: Which, value: string) => {
    setTimes((t) => ({ ...t, [which]: value }));
    setTyped((t) => ({ ...t, [which]: format12h(value) }));
  };

  const openAndroid = (which: Which) => {
    setField(which);
    DateTimePickerAndroid.open({
      value: timeToDate(times[which]),
      mode: 'time',
      is24Hour: false,
      onChange: (event, date) => {
        if (event.type === 'set' && date) setTime(which, dateToTime(date));
      },
    });
  };

  const summary = describeHours(times.openTime, times.closeTime);
  const ruleError = summary.invalid ? null : validate?.(times.openTime, times.closeTime) || null;
  const error = summary.invalid ? summary.label : ruleError;

  const renderCard = (which: Which) => {
    const active = field === which;
    const isOpen = which === 'openTime';
    const Icon = isOpen ? Sun : Moon;
    const label = isOpen ? 'Opens' : 'Closes';
    const onPress = () => (Platform.OS === 'android' ? openAndroid(which) : setField(which));
    return (
      <TouchableOpacity
        key={which}
        style={[styles.card, active && styles.cardActive, !!error && styles.cardError]}
        onPress={onPress}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        accessibilityLabel={`${label} at ${format12h(times[which])}. Change`}
      >
        <View style={styles.cardHead}>
          <Icon size={14} color={active ? Colors.primary : Colors.textMuted} />
          <Text style={[styles.cardLabel, active && { color: Colors.primary }]}>{label}</Text>
        </View>
        {Platform.OS === 'web' ? (
          <TextInput
            value={typed[which]}
            onFocus={() => setField(which)}
            onChangeText={(t) => {
              setTyped((prev) => ({ ...prev, [which]: t }));
              const parsed = parseTypedTime(t);
              if (parsed) setTimes((prev) => ({ ...prev, [which]: parsed }));
            }}
            onBlur={() => setTyped((prev) => ({ ...prev, [which]: format12h(times[which]) }))}
            style={[styles.cardTime, styles.webInput]}
            accessibilityLabel={`${label} time`}
          />
        ) : (
          <Text style={styles.cardTime}>{format12h(times[which])}</Text>
        )}
        {Platform.OS === 'android' ? <Text style={styles.cardHint}>Tap to change</Text> : null}
      </TouchableOpacity>
    );
  };

  return (
    <BottomSheet
      visible={visible}
      title={dayLabel}
      subtitle={channelLabel}
      onClose={onClose}
      footer={
        <View style={styles.footer}>
          <PrimaryButton label="Cancel" tone="secondary" onPress={onClose} style={styles.flex} />
          <PrimaryButton
            label={applyToAll ? 'Set for all open days' : 'Set hours'}
            onPress={() => onSave({ ...times, applyToAll })}
            disabled={!!error}
            style={styles.flex}
          />
        </View>
      }
    >
      <View style={styles.cards}>
        {renderCard('openTime')}
        <View style={styles.arrow}>
          <Text style={styles.arrowText}>→</Text>
        </View>
        {renderCard('closeTime')}
      </View>

      <View style={[styles.summary, error ? styles.summaryError : summary.overnight ? styles.summaryNight : null]}>
        {error ? <CircleAlert size={14} color={Colors.danger} /> : <Clock size={14} color={Colors.textMuted} />}
        <Text style={[styles.summaryText, !!error && { color: Colors.danger }]}>{error || summary.label}</Text>
      </View>

      {Platform.OS === 'ios' ? (
        <View style={styles.wheel}>
          <DateTimePicker
            value={timeToDate(times[field])}
            mode="time"
            display="spinner"
            minuteInterval={1}
            onChange={(_, date) => date && setTime(field, dateToTime(date))}
            textColor={Colors.text}
            themeVariant="light"
            accessibilityLabel={field === 'openTime' ? 'Opening time' : 'Closing time'}
          />
        </View>
      ) : null}

      <Text style={styles.quickTitle}>{field === 'openTime' ? 'Quick opening times' : 'Quick closing times'}</Text>
      <View style={styles.chips}>
        {QUICK[field].map((q) => {
          const active = times[field] === q.value;
          return (
            <TouchableOpacity
              key={q.value}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => setTime(field, q.value)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{q.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {otherOpenDays > 0 ? (
        <View style={styles.applyRow}>
          <View style={styles.flex}>
            <Text style={styles.applyTitle}>Use for all open days</Text>
            <Text style={styles.applyDesc}>{`Also set these hours on the other ${otherOpenDays} open day${otherOpenDays === 1 ? '' : 's'}.`}</Text>
          </View>
          <Switch
            value={applyToAll}
            onValueChange={setApplyToAll}
            trackColor={{ false: Colors.cardBorder, true: Colors.success }}
            thumbColor="#FFFFFF"
            ios_backgroundColor={Colors.cardBorder}
            accessibilityLabel="Use for all open days"
          />
        </View>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  footer: { flex: 1, flexDirection: 'row', gap: 10 }, // fills the sheet's footer row
  cards: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
  arrow: { justifyContent: 'center' },
  arrowText: { fontSize: 18, color: Colors.textSubtle },
  card: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: Colors.cardBorder,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    backgroundColor: Colors.background,
  },
  cardActive: { borderColor: Colors.primary, backgroundColor: Colors.primaryLight },
  cardError: { borderColor: Colors.danger },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardLabel: { fontSize: 12, fontWeight: '800', color: Colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5 },
  cardTime: { fontSize: 24, fontWeight: '800', color: Colors.text, marginTop: 4 },
  webInput: { padding: 0, outlineStyle: 'none' } as any,
  cardHint: { fontSize: 11, color: Colors.textSubtle, marginTop: 2 },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: Colors.cardSurface,
  },
  summaryNight: { backgroundColor: Colors.statusActive.bg },
  summaryError: { backgroundColor: Colors.statusRejected.bg },
  summaryText: { flex: 1, fontSize: 13, fontWeight: '600', color: Colors.textMuted },
  wheel: { alignItems: 'center', marginTop: 8 },
  quickTitle: { fontSize: 12, fontWeight: '800', color: Colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 16, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1.5, borderColor: Colors.cardBorder, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  chipActive: { borderColor: Colors.primary, backgroundColor: Colors.primaryLight },
  chipText: { fontSize: 13, fontWeight: '700', color: Colors.textMuted },
  chipTextActive: { color: Colors.primary },
  applyRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 18, paddingTop: 14, borderTopWidth: 1, borderTopColor: Colors.cardBorder },
  applyTitle: { fontSize: 15, fontWeight: '700', color: Colors.text },
  applyDesc: { fontSize: 12, color: Colors.textMuted, marginTop: 2 },
});
