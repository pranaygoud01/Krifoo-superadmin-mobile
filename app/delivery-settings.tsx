import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, KeyboardAvoidingView } from 'react-native';
import { useRouter } from 'expo-router';
import { ScreenHeader } from '../components/ScreenHeader';
import { Colors } from '../constants/colors';
import { restaurantOwnerService } from '../services/restaurant-owner.service';
import { deliveryZonesService, type KrifooDeliveryCharges } from '../services/delivery-zones.service';
import { useToast } from '../context/ToastContext';
import { Clock, ShoppingCart, Receipt, Info, MapPinned, Globe } from 'lucide-react-native';
import {
  ErrorView,
  FormFrame,
  FormSection,
  HeaderPillButton,
  LoadingState,
  Notice,
  SAVE_BAR_SPACE,
  SaveBar,
  StepperField,
  formStyles,
  isEqualJSON,
  numberError,
  useFormLayout,
  useUnsavedChangesGuard,
} from '../components/settings/FormKit';
import { KEYBOARD_BEHAVIOR } from '../utils/keyboard';
import { tierRows } from '../utils/settingsSummary';

/**
 * Krifoo app delivery: the delivery estimate, the minimum order, and (read-only) what customers pay.
 * Backend: GET /api/restaurants/me, PUT /api/restaurants/settings { defaultDeliveryTime 5–180, minOrderValue £0–500 },
 *          GET /api/restaurants/delivery-charges (Krifoo's charge tiers + handling charge, set by the super admin).
 * The old "free delivery within", "charge per mile", "maximum distance" and "handling %" fields are not
 * shown: Krifoo app checkout never used them (orderCalculation.calculateDeliveryFee / calculateOrderPricing).
 * Their stored values are left untouched.
 */

type Form = { defaultDeliveryTime: string; minOrderValue: string };

const toForm = (r: any): Form => ({
  defaultDeliveryTime: String(typeof r?.defaultDeliveryTime === 'number' ? r.defaultDeliveryTime : 30),
  minOrderValue: (Number(r?.deliverySettings?.minOrderValue) || 0).toFixed(2),
});

function validate(f: Form): Partial<Record<keyof Form, string>> {
  const e: Partial<Record<keyof Form, string>> = {};
  const t = numberError(f.defaultDeliveryTime, 5, 180, { integer: true });
  const m = numberError(f.minOrderValue, 0, 500);
  if (t) e.defaultDeliveryTime = t;
  if (m) e.minOrderValue = m;
  return e;
}

export default function DeliveryTimeChargesScreen() {
  const router = useRouter();
  const { showToast } = useToast();
  const { gutter, isTablet } = useFormLayout();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<Form>(toForm(null));
  const [saved, setSaved] = useState<Form>(toForm(null));
  const [charges, setCharges] = useState<KrifooDeliveryCharges | null>(null);

  const dirty = !isEqualJSON(form, saved);
  useUnsavedChangesGuard(dirty);
  const errors = useMemo(() => validate(form), [form]);
  const errorCount = Object.keys(errors).length;

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [res, chargeRes] = await Promise.all([
        restaurantOwnerService.getRestaurantProfile(),
        deliveryZonesService.getKrifooCharges().catch(() => null),
      ]);
      if (res.success && res.data) {
        const f = toForm(res.data);
        setForm(f);
        setSaved(f);
      } else {
        setLoadError(res.message || 'Delivery settings could not be loaded.');
      }
      if (chargeRes?.success && chargeRes.data) setCharges(chargeRes.data);
    } catch (e: any) {
      setLoadError(e?.message || 'Could not reach the server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const set = (key: keyof Form) => (v: string) => setForm((prev) => ({ ...prev, [key]: v }));

  const save = async () => {
    if (errorCount) {
      showToast({ title: 'Check highlighted fields', message: 'Some values are out of range.', type: 'error' });
      return;
    }
    setSaving(true);
    try {
      const res = await restaurantOwnerService.updateRestaurantSettings({
        defaultDeliveryTime: parseInt(form.defaultDeliveryTime, 10),
        minOrderValue: Number(Number(form.minOrderValue).toFixed(2)),
      });
      if (res.success) {
        const fresh = await restaurantOwnerService.getRestaurantProfile();
        const stored = fresh.success && fresh.data ? toForm(fresh.data) : form;
        setForm(stored);
        setSaved(stored);
        showToast({ title: 'Saved', message: 'New Krifoo app orders use these values.', type: 'success' });
      } else {
        showToast({ title: 'Save failed', message: res.message || 'Could not save delivery settings.', type: 'error' });
      }
    } catch (e: any) {
      showToast({ title: 'Save failed', message: e?.message || 'Could not reach the server.', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const rows = charges ? tierRows(charges.tiers) : [];
  const lastTier = charges?.tiers.length ? Math.max(...charges.tiers.map((t) => t.maxDistance)) : null;

  return (
    <KeyboardAvoidingView style={formStyles.screen} behavior={KEYBOARD_BEHAVIOR}>
      <ScreenHeader title="Delivery time & charges" subtitle="Krifoo app delivery" />

      {loading ? (
        <LoadingState label="Loading delivery settings…" />
      ) : loadError ? (
        <ErrorView message={loadError} onRetry={load} />
      ) : (
        <ScrollView
          contentContainerStyle={[formStyles.scroll, { paddingHorizontal: gutter, paddingBottom: SAVE_BAR_SPACE }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <FormFrame>
            <View style={isTablet ? styles.twoCol : undefined}>
              <View style={isTablet ? styles.col : undefined}>
                <FormSection icon={Clock} title="Delivery time" description="The delivery estimate customers see at checkout.">
                  <StepperField
                    label="Usual delivery time"
                    value={form.defaultDeliveryTime}
                    onChange={set('defaultDeliveryTime')}
                    step={5}
                    min={5}
                    max={180}
                    suffix="min"
                    presets={[20, 30, 45, 60]}
                    formatPreset={(n) => `${n} min`}
                    hint="5 to 180 minutes. You can still change it on each order."
                    error={errors.defaultDeliveryTime}
                  />
                </FormSection>
              </View>
              <View style={isTablet ? styles.col : undefined}>
                <FormSection icon={ShoppingCart} title="Minimum order" description="The smallest basket you’ll deliver.">
                  <StepperField
                    label="Minimum for delivery"
                    value={form.minOrderValue}
                    onChange={set('minOrderValue')}
                    step={1}
                    min={0}
                    max={500}
                    decimals={2}
                    prefix="£"
                    presets={[0, 10, 15, 20]}
                    formatPreset={(n) => (n === 0 ? 'None' : `£${n}`)}
                    hint="Items total, before fees. £0 means no minimum. Pickup and your till aren’t affected."
                    error={errors.minOrderValue}
                  />
                </FormSection>
              </View>
            </View>

            <FormSection icon={Receipt} title="What customers pay" description="Delivery charges on the Krifoo app. Krifoo sets these.">
              {charges ? (
                <>
                  <View style={styles.table}>
                    {rows.map((row) => (
                      <View key={row.label} style={[styles.tr, styles.trDivider]}>
                        <Text style={styles.td}>{row.label}</Text>
                        <Text style={[styles.tdValue, row.fee === 'Free' && styles.free]}>{row.fee}</Text>
                      </View>
                    ))}
                    <View style={styles.tr}>
                      <Text style={styles.td}>Handling charge, every order</Text>
                      <Text style={styles.tdValue}>£{charges.handlingCharge.toFixed(2)}</Text>
                    </View>
                  </View>
                  {lastTier !== null && (
                    <Text style={styles.footnote}>
                      Beyond {lastTier} mi there’s no delivery, even if your delivery distance is larger. Only addresses
                      whose postcode is on your list can still order, with no delivery charge.
                    </Text>
                  )}
                  <View style={{ marginTop: 12 }}>
                    <Notice tone="info" icon={Info}>
                      To change these charges, contact Krifoo support. Your website can use its own fees.
                    </Notice>
                  </View>
                </>
              ) : (
                <Text style={styles.footnote}>Delivery charges couldn’t be loaded. Reopen this screen to try again.</Text>
              )}
              <View style={styles.links}>
                <HeaderPillButton label="Delivery area" icon={MapPinned} onPress={() => router.push('/delivery-zones')} />
                <HeaderPillButton label="Website fees" icon={Globe} onPress={() => router.push('/external-website-settings')} />
              </View>
            </FormSection>
          </FormFrame>
        </ScrollView>
      )}

      <SaveBar visible={dirty && !loading} saving={saving} errorCount={errorCount} onSave={save} onDiscard={() => setForm(saved)} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  twoCol: { flexDirection: 'row', gap: 16 },
  col: { flex: 1 },
  table: { borderRadius: 12, borderWidth: 1, borderColor: Colors.cardBorder, overflow: 'hidden' },
  tr: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12 },
  trDivider: { borderBottomWidth: 1, borderBottomColor: Colors.cardBorder },
  td: { flex: 1, fontSize: 14, color: Colors.text, fontWeight: '600' },
  tdValue: { fontSize: 15, fontWeight: '800', color: Colors.text },
  free: { color: Colors.success },
  footnote: { fontSize: 12, lineHeight: 17, color: Colors.textSubtle, marginTop: 10 },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
});
