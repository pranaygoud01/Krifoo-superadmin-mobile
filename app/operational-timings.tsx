import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Switch, TouchableOpacity } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ScreenHeader } from '../components/ScreenHeader';
import { Colors } from '../constants/colors';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { restaurantService } from '../services/restaurant.service';
import { restaurantOwnerService } from '../services/restaurant-owner.service';
import { Clock, Truck, Globe, Copy, CircleAlert, Info, ChevronRight } from 'lucide-react-native';
import { Restaurant } from '../types';
import { hoursHint } from '../utils/settingsSummary';
import { describeHours, format12h } from '../utils/timeOfDay';
import { DayHoursSheet } from '../components/settings/DayHoursSheet';
import { RestaurantPicker } from '../components/settings/RestaurantPicker';
import {
  ErrorView,
  FormFrame,
  FormSection,
  LoadingState,
  Notice,
  PrimaryButton,
  SAVE_BAR_SPACE,
  SaveBar,
  formStyles,
  isEqualJSON,
  useFormLayout,
  useUnsavedChangesGuard,
} from '../components/settings/FormKit';

/**
 * Store opening hours. Delivery hours for the Krifoo app and the website are set on their own
 * screen (delivery-hours.tsx) and must sit inside these hours.
 * Owner:       GET/PUT /api/restaurants/timings
 * Super admin: GET/PUT /api/admin/restaurants/:id/timings
 * Only `timings` is sent; the backend keeps the delivery hours and re-checks them against the new
 * store hours (it refuses the save, with a message, if a delivery time would fall outside).
 */

interface DaySchedule {
  day: string;
  isOpen: boolean;
  openTime: string;
  closeTime: string;
}

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const DAY_LABEL = (d: string) => d.charAt(0).toUpperCase() + d.slice(1);

const normalise = (list: any[] | undefined): DaySchedule[] =>
  DAYS.map((day) => {
    const found = (list || []).find((t) => String(t.day).toLowerCase() === day);
    return found
      ? { day, isOpen: !!found.isOpen, openTime: found.openTime || '09:00', closeTime: found.closeTime || '22:00' }
      : { day, isOpen: false, openTime: '09:00', closeTime: '22:00' };
  });

function validate(list: DaySchedule[]): Record<string, string> {
  const errs: Record<string, string> = {};
  list.forEach((d) => {
    if (d.isOpen && d.openTime === d.closeTime) errs[d.day] = 'Opening and closing times can’t be the same.';
  });
  return errs;
}

export default function OpeningHoursScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ restaurantId?: string }>();
  const { user } = useAuth();
  const { showToast } = useToast();
  const { gutter, isTablet } = useFormLayout();
  const isSuperAdmin = user?.userType === 'super_admin';

  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [restaurantId, setRestaurantId] = useState<string>(params.restaurantId || '');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [hours, setHours] = useState<DaySchedule[]>(normalise([]));
  const [saved, setSaved] = useState<DaySchedule[]>(normalise([]));
  /** Days as stored (may hold several windows); unedited days are sent back unchanged */
  const [raw, setRaw] = useState<any[]>([]);
  const [editingDay, setEditingDay] = useState<string | null>(null);

  const dirty = !isEqualJSON(hours, saved);
  useUnsavedChangesGuard(dirty);

  const errors = useMemo(() => validate(hours), [hours]);
  const noOpenDay = !hours.some((d) => d.isOpen);
  const errorCount = Object.keys(errors).length + (noOpenDay ? 1 : 0);

  /* ── Data ─────────────────────────────────────────────────────────────── */

  const fetchHours = useCallback(
    async (id?: string) => {
      const res: any =
        isSuperAdmin && id ? await restaurantService.getRestaurantTimings(id) : await restaurantOwnerService.getRestaurantTimings();
      if (res.success && res.data) {
        const h = normalise(res.data.timings);
        setRaw(Array.isArray(res.data.timings) ? res.data.timings : []);
        setHours(h);
        setSaved(h);
      } else {
        throw new Error(res.message || 'Opening hours could not be loaded.');
      }
    },
    [isSuperAdmin]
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

  const updateDay = (day: string, patch: Partial<DaySchedule>) =>
    setHours((prev) => prev.map((d) => (d.day === day ? { ...d, ...patch } : d)));

  const copyMondayToAll = () =>
    setHours((prev) => {
      const mon = prev.find((d) => d.day === 'monday');
      return mon ? prev.map((d) => ({ ...d, isOpen: mon.isOpen, openTime: mon.openTime, closeTime: mon.closeTime })) : prev;
    });

  const applyDayHours = ({ openTime, closeTime, applyToAll }: { openTime: string; closeTime: string; applyToAll: boolean }) => {
    if (!editingDay) return;
    setHours((prev) =>
      prev.map((d) => (d.day === editingDay || (applyToAll && d.isOpen) ? { ...d, isOpen: true, openTime, closeTime } : d))
    );
    setEditingDay(null);
  };

  /* ── Save ─────────────────────────────────────────────────────────────── */

  const save = async () => {
    if (errorCount) {
      showToast({ title: 'Check your hours', message: noOpenDay ? 'Open at least one day.' : 'Some days need fixing before saving.', type: 'error' });
      return;
    }
    // Days that weren't touched go back exactly as stored (keeps split opening hours).
    const timings = hours.map((d) => {
      const before = saved.find((s) => s.day === d.day);
      const stored = raw.find((r) => String(r.day).toLowerCase() === d.day);
      return stored && isEqualJSON(d, before) ? stored : d;
    });
    setSaving(true);
    try {
      const res: any = isSuperAdmin
        ? await restaurantService.updateRestaurantTimings(restaurantId, { timings })
        : await restaurantOwnerService.updateRestaurantTimings({ timings });
      if (res.success) {
        await fetchHours(isSuperAdmin ? restaurantId : undefined).catch(() => setSaved(hours));
        showToast({ title: 'Opening hours saved', message: 'Customers see the new hours straight away.', type: 'success' });
      } else {
        showToast({ title: 'Save failed', message: res.message || 'Could not save hours.', type: 'error' });
      }
    } catch (e: any) {
      showToast({ title: 'Save failed', message: e?.message || 'Could not reach the server.', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  /* ── Render ───────────────────────────────────────────────────────────── */

  const openDays = hours.filter((d) => d.isOpen).length;
  const editDay = editingDay ? hours.find((d) => d.day === editingDay) : undefined;
  const otherOpenDays = editingDay ? hours.filter((d) => d.isOpen && d.day !== editingDay).length : 0;
  const splitDays = raw.filter((r) => Array.isArray(r.slots) && r.slots.length > 1).map((r) => DAY_LABEL(String(r.day)));

  return (
    <View style={formStyles.screen}>
      <ScreenHeader title="Opening hours" subtitle="When your store is open" />

      {loading ? (
        <LoadingState label="Loading opening hours…" />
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

            <FormSection
              icon={Clock}
              title="Store hours"
              description="When you’re open. Pickup and table orders follow these hours, and delivery hours must sit inside them."
              right={<Text style={styles.openCount}>{openDays}/7 open</Text>}
            >
              {noOpenDay && (
                <Notice tone="danger" icon={CircleAlert}>
                  Open at least one day so customers can order.
                </Notice>
              )}
              {splitDays.length ? (
                <Notice tone="info" icon={Info}>
                  {`${splitDays.join(', ')} ${splitDays.length === 1 ? 'has' : 'have'} more than one opening time. Only the first is shown here; editing that day replaces them with one time.`}
                </Notice>
              ) : null}

              <View style={styles.days}>
                {hours.map((d, i) => {
                  const err = errors[d.day];
                  const raw0 = err ? null : hoursHint(d);
                  const hint = raw0 && !raw0.startsWith('Closes after midnight') ? raw0 : null;
                  return (
                    <View key={d.day} style={[styles.dayRow, i < hours.length - 1 && styles.dayDivider]}>
                      <View style={styles.dayTop}>
                        <Text style={[styles.dayName, isTablet && { width: 110 }, !d.isOpen && styles.dayNameClosed]}>
                          {isTablet ? DAY_LABEL(d.day) : DAY_LABEL(d.day).slice(0, 3)}
                        </Text>
                        {d.isOpen ? (
                          <TouchableOpacity
                            style={[styles.hoursPill, !!err && styles.hoursPillError]}
                            onPress={() => setEditingDay(d.day)}
                            activeOpacity={0.75}
                            accessibilityRole="button"
                            accessibilityLabel={`${DAY_LABEL(d.day)}: ${format12h(d.openTime)} to ${format12h(d.closeTime)}. Change hours`}
                          >
                            <View style={styles.flex}>
                              <Text style={styles.hoursText} numberOfLines={1}>
                                {format12h(d.openTime)} – {format12h(d.closeTime)}
                              </Text>
                              {!err ? <Text style={styles.hoursSub}>{describeHours(d.openTime, d.closeTime).label}</Text> : null}
                            </View>
                            <ChevronRight size={16} color={Colors.textSubtle} />
                          </TouchableOpacity>
                        ) : (
                          <Text style={styles.closed}>Closed</Text>
                        )}
                        <Switch
                          value={d.isOpen}
                          onValueChange={(v) => updateDay(d.day, { isOpen: v })}
                          trackColor={{ false: Colors.cardBorder, true: Colors.success }}
                          thumbColor="#FFFFFF"
                          ios_backgroundColor={Colors.cardBorder}
                          accessibilityLabel={`${DAY_LABEL(d.day)} open`}
                        />
                      </View>
                      {err ? (
                        <View style={styles.errRow}>
                          <CircleAlert size={12} color={Colors.danger} />
                          <Text style={styles.errText}>{err}</Text>
                        </View>
                      ) : hint ? (
                        <View style={styles.errRow}>
                          <Info size={12} color={Colors.statusPending.text} />
                          <Text style={[styles.errText, { color: Colors.statusPending.text }]}>{hint}</Text>
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </View>

              <View style={styles.actions}>
                <PrimaryButton label="Copy Monday to all days" icon={Copy} tone="secondary" onPress={copyMondayToAll} style={styles.flex} />
              </View>
            </FormSection>

            <FormSection icon={Truck} title="Delivery hours" description="Set separate delivery times for each channel, inside your store hours.">
              <TouchableOpacity
                style={styles.linkRow}
                onPress={() => router.push({ pathname: '/delivery-hours', params: { channel: 'krifoo', restaurantId } })}
                accessibilityRole="button"
              >
                <Truck size={18} color={Colors.primary} />
                <Text style={styles.linkText}>Krifoo app delivery hours</Text>
                <ChevronRight size={16} color={Colors.textSubtle} />
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.linkRow, { borderBottomWidth: 0 }]}
                onPress={() => router.push({ pathname: '/delivery-hours', params: { channel: 'website', restaurantId } })}
                accessibilityRole="button"
              >
                <Globe size={18} color={Colors.primary} />
                <Text style={styles.linkText}>Website delivery hours</Text>
                <ChevronRight size={16} color={Colors.textSubtle} />
              </TouchableOpacity>
            </FormSection>
          </FormFrame>
        </ScrollView>
      )}

      <SaveBar visible={dirty && !loading} saving={saving} errorCount={errorCount} onSave={save} onDiscard={() => setHours(saved)} />

      <DayHoursSheet
        visible={!!editDay}
        dayLabel={editDay ? DAY_LABEL(editDay.day) : ''}
        channelLabel="Store hours"
        openTime={editDay?.openTime || '09:00'}
        closeTime={editDay?.closeTime || '22:00'}
        otherOpenDays={otherOpenDays}
        onClose={() => setEditingDay(null)}
        onSave={applyDayHours}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  openCount: { fontSize: 12, fontWeight: '800', color: Colors.textMuted },
  days: { marginTop: 8 },
  dayRow: { paddingVertical: 10 },
  dayDivider: { borderBottomWidth: 1, borderBottomColor: Colors.cardBorder },
  dayTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dayName: { width: 52, fontSize: 15, fontWeight: '700', color: Colors.text },
  dayNameClosed: { color: Colors.textSubtle },
  hoursPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.cardBorder,
    backgroundColor: Colors.cardSurface,
  },
  hoursPillError: { borderColor: Colors.danger, backgroundColor: '#FFFBFB' },
  hoursText: { fontSize: 15, fontWeight: '800', color: Colors.text },
  hoursSub: { fontSize: 11, fontWeight: '600', color: Colors.textMuted, marginTop: 1 },
  closed: { flex: 1, paddingLeft: 12, fontSize: 15, fontWeight: '600', color: Colors.textSubtle },
  errRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 5, marginTop: 6 },
  errText: { flex: 1, fontSize: 12, fontWeight: '600', color: Colors.danger },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.cardBorder,
  },
  linkText: { flex: 1, fontSize: 15, fontWeight: '700', color: Colors.text },
});
