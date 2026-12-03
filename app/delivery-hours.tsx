import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Switch, TouchableOpacity } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Truck, Globe, Plus, X, Copy, RefreshCw, CircleAlert, Info, Store } from 'lucide-react-native';
import { ScreenHeader } from '../components/ScreenHeader';
import { Colors } from '../constants/colors';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { restaurantService } from '../services/restaurant.service';
import { restaurantOwnerService } from '../services/restaurant-owner.service';
import { RestaurantPicker } from '../components/settings/RestaurantPicker';
import { DayHoursSheet } from '../components/settings/DayHoursSheet';
import { Restaurant } from '../types';
import { format12h } from '../utils/timeOfDay';
import {
  HoursDay,
  TimeWindow,
  dayLabel,
  describeWindows,
  hoursIssues,
  suggestWindow,
  toHoursDays,
  toPayload,
  windowIssue,
} from '../utils/deliveryHours';
import {
  ErrorView,
  FormFrame,
  FormSection,
  HeaderPillButton,
  LoadingState,
  Notice,
  PrimaryButton,
  SAVE_BAR_SPACE,
  SaveBar,
  ToggleRow,
  formStyles,
  isEqualJSON,
  useFormLayout,
  useUnsavedChangesGuard,
} from '../components/settings/FormKit';

/**
 * Delivery hours for one channel: the Krifoo app (`channel=krifoo`, default) or the website
 * (`channel=website`). Each day can have several delivery times, all inside that day's store hours.
 * Owner:       GET/PUT /api/restaurants/timings
 * Super admin: GET/PUT /api/admin/restaurants/:id/timings
 * Only this channel's fields are sent (plus the store hours as loaded); the backend keeps the rest.
 */

type Channel = 'krifoo' | 'website';

const META: Record<Channel, { title: string; subtitle: string; customKey: string; listKey: string; icon: any }> = {
  krifoo: {
    title: 'Krifoo app delivery hours',
    subtitle: 'When app customers can get delivery',
    customKey: 'hasCustomDeliveryTimings',
    listKey: 'deliveryTimings',
    icon: Truck,
  },
  website: {
    title: 'Website delivery hours',
    subtitle: 'When website customers can get delivery',
    customKey: 'hasCustomExternalDeliveryTimings',
    listKey: 'externalDeliveryTimings',
    icon: Globe,
  },
};

type Form = { custom: boolean; days: HoursDay[] };

export default function DeliveryHoursScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ channel?: string; restaurantId?: string }>();
  const channel: Channel = params.channel === 'website' ? 'website' : 'krifoo';
  const meta = META[channel];
  const { user } = useAuth();
  const { showToast } = useToast();
  const { gutter, isTablet } = useFormLayout();
  const isSuperAdmin = user?.userType === 'super_admin';

  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [restaurantId, setRestaurantId] = useState<string>(params.restaurantId || '');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [rawStore, setRawStore] = useState<any[]>([]);
  const [store, setStore] = useState<HoursDay[]>(toHoursDays([]));
  const [form, setForm] = useState<Form>({ custom: false, days: toHoursDays([]) });
  const [saved, setSaved] = useState<Form>({ custom: false, days: toHoursDays([]) });
  /** Window being edited: index -1 = new window */
  const [editing, setEditing] = useState<{ day: string; index: number; window: TimeWindow } | null>(null);

  const dirty = !isEqualJSON(form, saved);
  useUnsavedChangesGuard(dirty);
  const issues = useMemo(() => (form.custom ? hoursIssues(form.days, store) : {}), [form, store]);
  const errorCount = Object.keys(issues).length;

  const apply = (data: any) => {
    const storeDays = toHoursDays(data?.timings);
    const custom = data?.[meta.customKey] === true;
    // Not customised yet → start from the store's hours so there's something to edit.
    const days = custom ? toHoursDays(data?.[meta.listKey]) : storeDays.map((d) => ({ ...d, windows: [...d.windows] }));
    setRawStore(Array.isArray(data?.timings) ? data.timings : []);
    setStore(storeDays);
    setForm({ custom, days });
    setSaved({ custom, days });
  };

  const fetchHours = useCallback(
    async (id?: string) => {
      const res: any = isSuperAdmin && id ? await restaurantService.getRestaurantTimings(id) : await restaurantOwnerService.getRestaurantTimings();
      if (res.success && res.data) apply(res.data);
      else throw new Error(res.message || 'Delivery hours could not be loaded.');
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isSuperAdmin, channel]
  );

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      if (isSuperAdmin) {
        const list: any = await restaurantService.getRestaurants({ limit: 100 });
        const items: Restaurant[] = list.data || [];
        setRestaurants(items);
        const target = params.restaurantId || items[0]?._id;
        if (!target) throw new Error('There are no restaurants to configure yet.');
        setRestaurantId(target);
        await fetchHours(target);
      } else {
        await fetchHours();
      }
    } catch (e: any) {
      setLoadError(e?.message || 'Could not reach the server.');
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin, params.restaurantId, fetchHours]);

  useEffect(() => {
    load();
  }, [load]);

  const switchRestaurant = async (r: Restaurant) => {
    if (r._id === restaurantId) return;
    if (dirty) {
      showToast({ title: 'Unsaved changes', message: 'Save or discard your changes before switching restaurant.', type: 'error' });
      return;
    }
    setLoading(true);
    try {
      setRestaurantId(r._id);
      await fetchHours(r._id);
    } catch (e: any) {
      showToast({ title: 'Couldn’t load hours', message: e?.message || 'Try again.', type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  /* ── Editing ──────────────────────────────────────────────────────────── */

  const setDays = (fn: (days: HoursDay[]) => HoursDay[]) => setForm((prev) => ({ ...prev, days: fn(prev.days) }));
  const patchDay = (day: string, patch: Partial<HoursDay>) => setDays((days) => days.map((d) => (d.day === day ? { ...d, ...patch } : d)));
  const storeDayOf = (day: string) => store.find((s) => s.day === day);

  const toggleDay = (day: HoursDay, on: boolean) => {
    if (on && !day.windows.length) {
      patchDay(day.day, { isOpen: true, windows: (storeDayOf(day.day)?.windows || []).map((w) => ({ ...w })) });
    } else {
      patchDay(day.day, { isOpen: on });
    }
  };

  const removeWindow = (day: HoursDay, index: number) => {
    const windows = day.windows.filter((_, i) => i !== index);
    patchDay(day.day, { windows, isOpen: windows.length > 0 ? day.isOpen : false });
  };

  const saveWindow = ({ openTime, closeTime }: { openTime: string; closeTime: string }) => {
    if (!editing) return;
    setDays((days) =>
      days.map((d) => {
        if (d.day !== editing.day) return d;
        const windows = editing.index < 0 ? [...d.windows, { openTime, closeTime }] : d.windows.map((w, i) => (i === editing.index ? { openTime, closeTime } : w));
        return { ...d, isOpen: true, windows: windows.sort((a, b) => a.openTime.localeCompare(b.openTime)) };
      })
    );
    setEditing(null);
  };

  const matchStore = () => setDays(() => store.map((d) => ({ ...d, windows: d.windows.map((w) => ({ ...w })) })));

  const copyMondayToAll = () =>
    setDays((days) => {
      const mon = days.find((d) => d.day === 'monday');
      if (!mon) return days;
      // Only to days the store is open; windows that don't fit that day's store hours will show an error.
      return days.map((d) => (storeDayOf(d.day)?.isOpen ? { ...d, isOpen: mon.isOpen, windows: mon.windows.map((w) => ({ ...w })) } : d));
    });

  /* ── Save ─────────────────────────────────────────────────────────────── */

  const save = async () => {
    if (errorCount) {
      showToast({ title: 'Check your delivery hours', message: 'Some days need fixing before saving.', type: 'error' });
      return;
    }
    const payload = {
      timings: rawStore,
      [meta.customKey]: form.custom,
      [meta.listKey]: toPayload(form.custom ? form.days : store),
    };
    setSaving(true);
    try {
      const res: any = isSuperAdmin
        ? await restaurantService.updateRestaurantTimings(restaurantId, payload as any)
        : await restaurantOwnerService.updateRestaurantTimings(payload);
      if (res.success) {
        await fetchHours(isSuperAdmin ? restaurantId : undefined).catch(() => setSaved(form));
        showToast({ title: 'Delivery hours saved', message: 'Customers see the new times straight away.', type: 'success' });
      } else {
        showToast({ title: 'Save failed', message: res.message || 'Could not save delivery hours.', type: 'error' });
      }
    } catch (e: any) {
      showToast({ title: 'Save failed', message: e?.message || 'Could not reach the server.', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  /* ── Render ───────────────────────────────────────────────────────────── */

  const editingDay = editing ? form.days.find((d) => d.day === editing.day) : undefined;
  const otherWindows = editing && editingDay ? editingDay.windows.filter((_, i) => i !== editing.index) : [];

  return (
    <View style={formStyles.screen}>
      <ScreenHeader title={meta.title} subtitle={meta.subtitle} />

      {loading ? (
        <LoadingState label="Loading delivery hours…" />
      ) : loadError ? (
        <ErrorView message={loadError} onRetry={load} />
      ) : (
        <ScrollView
          contentContainerStyle={[formStyles.scroll, { paddingHorizontal: gutter, paddingBottom: SAVE_BAR_SPACE }]}
          showsVerticalScrollIndicator={false}
        >
          <FormFrame>
            {isSuperAdmin && (
              <RestaurantPicker
                restaurants={restaurants}
                selectedId={restaurantId}
                selectedName={restaurants.find((r) => r._id === restaurantId)?.restaurantName}
                onSelect={switchRestaurant}
              />
            )}

            <FormSection icon={meta.icon} title="Delivery times" description="Customers can order delivery, now or scheduled, only at these times.">
              <ToggleRow
                title="Same as store hours"
                description={form.custom ? 'Off: you set your own delivery times below.' : 'Delivery is available whenever the store is open.'}
                value={!form.custom}
                onChange={(same) => setForm((prev) => ({ ...prev, custom: !same }))}
                last
              />
              {!form.custom ? (
                <View style={styles.storeList}>
                  {store.map((d) => (
                    <View key={d.day} style={styles.storeRow}>
                      <Text style={styles.storeDay}>{isTablet ? dayLabel(d.day) : dayLabel(d.day).slice(0, 3)}</Text>
                      <Text style={[styles.storeHours, !d.isOpen && styles.muted]}>{describeWindows(d.windows)}</Text>
                    </View>
                  ))}
                  <View style={styles.storeLink}>
                    <HeaderPillButton label="Change store hours" icon={Store} onPress={() => router.push('/operational-timings')} />
                  </View>
                </View>
              ) : null}
            </FormSection>

            {form.custom ? (
              <FormSection icon={Info} title="Your delivery times" description="Add one or more times per day, e.g. 11:00 AM – 1:00 PM and 2:00 PM – 3:30 PM. Each must be within store hours.">
                {form.days.map((d, idx) => {
                  const storeDay = storeDayOf(d.day);
                  const storeClosed = !storeDay?.isOpen;
                  const issue = issues[d.day];
                  return (
                    <View key={d.day} style={[styles.dayBlock, idx < form.days.length - 1 && styles.divider]}>
                      <View style={styles.dayHead}>
                        <View style={styles.flex}>
                          <Text style={[styles.dayName, (!d.isOpen || storeClosed) && styles.muted]}>{dayLabel(d.day)}</Text>
                          <Text style={styles.storeRef}>{storeClosed ? 'Store closed' : `Store open ${describeWindows(storeDay!.windows)}`}</Text>
                        </View>
                        <Switch
                          value={d.isOpen && !storeClosed}
                          onValueChange={(v) => toggleDay(d, v)}
                          disabled={storeClosed}
                          trackColor={{ false: Colors.cardBorder, true: Colors.success }}
                          thumbColor="#FFFFFF"
                          ios_backgroundColor={Colors.cardBorder}
                          accessibilityLabel={`Deliver on ${dayLabel(d.day)}`}
                        />
                      </View>

                      {d.isOpen && !storeClosed ? (
                        <View style={styles.windows}>
                          {d.windows.map((w, i) => (
                            <View key={`${w.openTime}-${i}`} style={styles.windowChip}>
                              <TouchableOpacity
                                onPress={() => setEditing({ day: d.day, index: i, window: w })}
                                accessibilityRole="button"
                                accessibilityLabel={`${dayLabel(d.day)} delivery ${format12h(w.openTime)} to ${format12h(w.closeTime)}. Change`}
                              >
                                <Text style={styles.windowText}>
                                  {format12h(w.openTime)} – {format12h(w.closeTime)}
                                </Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                onPress={() => removeWindow(d, i)}
                                hitSlop={8}
                                accessibilityRole="button"
                                accessibilityLabel={`Remove ${format12h(w.openTime)} to ${format12h(w.closeTime)} on ${dayLabel(d.day)}`}
                              >
                                <X size={14} color={Colors.textMuted} />
                              </TouchableOpacity>
                            </View>
                          ))}
                          <TouchableOpacity
                            style={styles.addChip}
                            onPress={() => setEditing({ day: d.day, index: -1, window: suggestWindow(d, storeDay) })}
                            accessibilityRole="button"
                            accessibilityLabel={`Add a delivery time on ${dayLabel(d.day)}`}
                          >
                            <Plus size={14} color={Colors.primary} />
                            <Text style={styles.addText}>Add time</Text>
                          </TouchableOpacity>
                        </View>
                      ) : null}

                      {issue ? (
                        <View style={styles.errRow}>
                          <CircleAlert size={12} color={Colors.danger} />
                          <Text style={styles.errText}>{issue}</Text>
                        </View>
                      ) : null}
                    </View>
                  );
                })}

                <View style={styles.actions}>
                  <PrimaryButton label="Copy Monday to all days" icon={Copy} tone="secondary" onPress={copyMondayToAll} style={styles.flex} />
                  <PrimaryButton label="Match store hours" icon={RefreshCw} tone="secondary" onPress={matchStore} style={styles.flex} />
                </View>
              </FormSection>
            ) : null}

            <Notice tone="info" icon={Info}>
              {channel === 'krifoo'
                ? 'When customers schedule a delivery in the Krifoo app, they can only pick times inside these hours.'
                : 'Website customers can only order delivery inside these hours.'}
            </Notice>
          </FormFrame>
        </ScrollView>
      )}

      <SaveBar visible={dirty && !loading} saving={saving} errorCount={errorCount} onSave={save} onDiscard={() => setForm(saved)} />

      <DayHoursSheet
        visible={!!editing}
        dayLabel={editing ? dayLabel(editing.day) : ''}
        channelLabel={editing?.index === -1 ? 'Add a delivery time' : 'Change delivery time'}
        openTime={editing?.window.openTime || '11:00'}
        closeTime={editing?.window.closeTime || '13:00'}
        validate={(openTime, closeTime) => (editing ? windowIssue({ openTime, closeTime }, otherWindows, storeDayOf(editing.day)) : null)}
        onClose={() => setEditing(null)}
        onSave={saveWindow}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  muted: { color: Colors.textSubtle },
  storeList: { marginTop: 12, borderRadius: 12, backgroundColor: Colors.cardSurface, padding: 12, gap: 8 },
  storeRow: { flexDirection: 'row', gap: 10 },
  storeDay: { width: 52, fontSize: 14, fontWeight: '700', color: Colors.text },
  storeHours: { flex: 1, fontSize: 14, color: Colors.text },
  storeLink: { flexDirection: 'row', marginTop: 4 },
  dayBlock: { paddingVertical: 12, gap: 8 },
  divider: { borderBottomWidth: 1, borderBottomColor: Colors.cardBorder },
  dayHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dayName: { fontSize: 15, fontWeight: '800', color: Colors.text },
  storeRef: { fontSize: 12, color: Colors.textMuted, marginTop: 1 },
  windows: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  windowChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 12,
    paddingRight: 10,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: Colors.cardBorder,
    backgroundColor: Colors.background,
  },
  windowText: { fontSize: 14, fontWeight: '700', color: Colors.text },
  addChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: Colors.primary,
  },
  addText: { fontSize: 13, fontWeight: '700', color: Colors.primary },
  errRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 5 },
  errText: { flex: 1, fontSize: 12, fontWeight: '600', color: Colors.danger },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 },
});
