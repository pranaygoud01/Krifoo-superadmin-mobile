import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ScreenHeader } from '../components/ScreenHeader';
import { Colors } from '../constants/colors';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { restaurantService } from '../services/restaurant.service';
import { restaurantOwnerService } from '../services/restaurant-owner.service';
import { RestaurantPicker } from '../components/settings/RestaurantPicker';
import { Restaurant } from '../types';
import { Truck, ShoppingBag, CreditCard, UtensilsCrossed, CheckCircle2, CircleAlert, Info, Globe } from 'lucide-react-native';
import {
  ErrorView,
  FormFrame,
  FormSection,
  HeaderPillButton,
  LoadingState,
  Notice,
  SAVE_BAR_SPACE,
  SaveBar,
  ToggleRow,
  formStyles,
  isEqualJSON,
  useFormLayout,
  useUnsavedChangesGuard,
} from '../components/settings/FormKit';
import {
  KrifooAcceptance,
  krifooAcceptanceFrom,
  krifooAcceptanceIssues,
  krifooAcceptancePayload,
} from '../utils/settingsSummary';

/**
 * Krifoo app ordering & payments (website ordering lives in Website settings).
 * Owner:       GET /api/restaurants/me,         PUT /api/restaurants/settings
 * Super admin: GET /api/admin/restaurants/:id,  PUT /api/admin/restaurants/:id
 * What each switch does at checkout (backend checkRestaurantSwitches):
 *   acceptsDelivery / acceptsPickup        → order type allowed
 *   acceptsOnlineOrders ("Card payments")  → any card payment on the Krifoo app
 *   acceptsOnlineDelivery / acceptsOnlinePickup → card for that order type
 *   acceptsCashOnDelivery / acceptsPayAtCounter → cash for that order type
 * Pausing every order is the store's Online switch (isActive), not this screen.
 */

const ACTIVE_STRIPE = ['active', 'enabled', 'complete', 'verified'];

function OnOff({ on }: { on: boolean }) {
  return (
    <View style={[styles.pill, { backgroundColor: on ? Colors.statusApproved.bg : Colors.cardSurface }]}>
      <Text style={[styles.pillText, { color: on ? Colors.statusApproved.text : Colors.textMuted }]}>{on ? 'ON' : 'OFF'}</Text>
    </View>
  );
}

export default function OrderingPaymentsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ restaurantId?: string }>();
  const { user } = useAuth();
  const { showToast } = useToast();
  const { gutter } = useFormLayout();
  const isSuperAdmin = user?.userType === 'super_admin';

  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<KrifooAcceptance>(krifooAcceptanceFrom(null));
  const [saved, setSaved] = useState<KrifooAcceptance>(krifooAcceptanceFrom(null));

  const dirty = !isEqualJSON(form, saved);
  useUnsavedChangesGuard(dirty);
  const issues = useMemo(() => krifooAcceptanceIssues(form), [form]);
  const errorCount = Object.keys(issues).length;

  const apply = (r: Restaurant) => {
    const f = krifooAcceptanceFrom(r);
    setRestaurant(r);
    setForm(f);
    setSaved(f);
  };

  const loadRestaurant = useCallback(async (id: string) => {
    const res = await restaurantService.getRestaurantById(id);
    if (res.success && res.data) apply(res.data);
    else throw new Error(res.message || 'Restaurant details could not be loaded.');
  }, []);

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
        await loadRestaurant(target);
      } else {
        const res = await restaurantOwnerService.getRestaurantProfile();
        if (res.success && res.data) apply(res.data);
        else throw new Error(res.message || 'Your ordering settings could not be loaded.');
      }
    } catch (e: any) {
      setLoadError(e?.message || 'Could not reach the server.');
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin, params.restaurantId, loadRestaurant]);

  useEffect(() => {
    load();
  }, [load]);

  const switchRestaurant = async (r: Restaurant) => {
    if (r._id === restaurant?._id) return;
    if (dirty) {
      showToast({ title: 'Unsaved changes', message: 'Save or discard your changes before switching restaurant.', type: 'error' });
      return;
    }
    setLoading(true);
    try {
      await loadRestaurant(r._id);
    } catch (e: any) {
      showToast({ title: 'Couldn’t load restaurant', message: e?.message || 'Try again.', type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  const set = (key: keyof KrifooAcceptance) => (v: boolean) => setForm((prev) => ({ ...prev, [key]: v }));

  const save = async () => {
    if (errorCount) {
      showToast({ title: 'Customers couldn’t pay', message: 'Turn on a payment method for each order type you take.', type: 'error' });
      return;
    }
    setSaving(true);
    try {
      const payload = krifooAcceptancePayload(form);
      const res: any = isSuperAdmin
        ? await restaurantService.updateRestaurantDetails(restaurant!._id, payload)
        : await restaurantOwnerService.updateRestaurantSettings(payload);
      if (res.success) {
        // Show exactly what the server stored.
        if (res.data) apply(res.data);
        else setSaved(form);
        showToast({ title: 'Saved', message: 'New Krifoo app orders follow these settings.', type: 'success' });
      } else {
        showToast({ title: 'Save failed', message: res.message || 'Could not save ordering settings.', type: 'error' });
      }
    } catch (e: any) {
      showToast({ title: 'Save failed', message: e?.message || 'Could not reach the server.', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const stripeActive = ACTIVE_STRIPE.includes(String(restaurant?.stripeAccountStatus || '').toLowerCase());
  const diningAllowed = !restaurant?.restaurantType || restaurant.restaurantType === 'food_delivery_and_dining';
  const cardOffNote = 'Card payments are switched off below.';

  return (
    <View style={formStyles.screen}>
      <ScreenHeader title="Ordering & payments" subtitle="Orders from the Krifoo app" />

      {loading ? (
        <LoadingState label="Loading ordering settings…" />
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
                selectedId={restaurant?._id}
                selectedName={restaurant?.restaurantName}
                onSelect={switchRestaurant}
              />
            )}

            <Notice tone="info" icon={Info}>
              To pause all orders at once, use the Online switch at the top of Settings. Orders from your own website are set
              in Website settings.
            </Notice>

            {/* Delivery */}
            <FormSection icon={Truck} title="Delivery" description="Customers order and you deliver to them." right={<OnOff on={form.acceptsDelivery} />}>
              <ToggleRow
                title="Take delivery orders"
                description={form.acceptsDelivery ? 'Customers can choose delivery.' : 'Delivery is hidden from customers.'}
                value={form.acceptsDelivery}
                onChange={set('acceptsDelivery')}
                last={!form.acceptsDelivery}
              />
              {form.acceptsDelivery && (
                <>
                  <Text style={styles.subhead}>How customers pay for delivery</Text>
                  <ToggleRow
                    title="Card"
                    description={form.cardPayments ? 'Paid in the app before you get the order.' : cardOffNote}
                    value={form.cardPayments && form.acceptsOnlineDelivery}
                    onChange={set('acceptsOnlineDelivery')}
                    disabled={!form.cardPayments}
                  />
                  <ToggleRow
                    title="Cash on delivery"
                    description="Paid to the driver at the door."
                    value={form.acceptsCashOnDelivery}
                    onChange={set('acceptsCashOnDelivery')}
                    last
                  />
                  {issues.delivery ? <Notice tone="danger" icon={CircleAlert}>{issues.delivery}</Notice> : null}
                </>
              )}
            </FormSection>

            {/* Pickup */}
            <FormSection icon={ShoppingBag} title="Pickup" description="Customers collect the order from your store." right={<OnOff on={form.acceptsPickup} />}>
              <ToggleRow
                title="Take pickup orders"
                description={form.acceptsPickup ? 'Customers can choose pickup.' : 'Pickup is hidden from customers.'}
                value={form.acceptsPickup}
                onChange={set('acceptsPickup')}
                last={!form.acceptsPickup}
              />
              {form.acceptsPickup && (
                <>
                  <Text style={styles.subhead}>How customers pay for pickup</Text>
                  <ToggleRow
                    title="Card"
                    description={form.cardPayments ? 'Paid in the app before collecting.' : cardOffNote}
                    value={form.cardPayments && form.acceptsOnlinePickup}
                    onChange={set('acceptsOnlinePickup')}
                    disabled={!form.cardPayments}
                  />
                  <ToggleRow
                    title="Pay at counter"
                    description="Cash or card machine when they collect."
                    value={form.acceptsPayAtCounter}
                    onChange={set('acceptsPayAtCounter')}
                    last
                  />
                  {issues.pickup ? <Notice tone="danger" icon={CircleAlert}>{issues.pickup}</Notice> : null}
                </>
              )}
            </FormSection>

            {/* Card master switch */}
            <FormSection icon={CreditCard} title="Card payments" description="Online card payments through Stripe." right={<OnOff on={form.cardPayments} />}>
              <ToggleRow
                title="Accept card payments"
                description={
                  form.cardPayments
                    ? 'Choose above which order types can be paid by card.'
                    : 'Customers can only pay cash or at the counter.'
                }
                value={form.cardPayments}
                onChange={set('cardPayments')}
                last
              />
              {form.cardPayments && !stripeActive && (
                <View style={styles.gap}>
                  <Notice tone="warning" icon={CircleAlert} title="Stripe isn’t active yet">
                    <Text style={styles.noticeText}>Card payments are paid out to your Stripe account. Finish setting it up in Payouts.</Text>
                    {!isSuperAdmin && (
                      <View style={styles.noticeAction}>
                        <HeaderPillButton label="Open Payouts" onPress={() => router.push('/payout-settings')} />
                      </View>
                    )}
                  </Notice>
                </View>
              )}
            </FormSection>

            {/* Table bookings */}
            <FormSection icon={UtensilsCrossed} title="Table bookings" description="Dine-in guests reserve a table in the app.">
              <ToggleRow
                title="Take table bookings"
                description={diningAllowed ? (form.acceptsDining ? 'Guests can book a table.' : 'Booking is hidden from guests.') : 'Only for Food & Dining stores. Change your business type in Store profile.'}
                value={diningAllowed && form.acceptsDining}
                onChange={set('acceptsDining')}
                disabled={!diningAllowed}
                last
              />
            </FormSection>

            {/* Auto approve */}
            <FormSection icon={CheckCircle2} title="New orders" description="What happens when a paid order comes in.">
              <ToggleRow
                title="Accept orders automatically"
                description={
                  form.autoApproveOrders
                    ? 'Paid orders are accepted straight away, so you don’t need to tap Accept.'
                    : 'You accept or reject each order yourself.'
                }
                value={form.autoApproveOrders}
                onChange={set('autoApproveOrders')}
                last
              />
            </FormSection>

            {!isSuperAdmin && (
              <View style={styles.footerLink}>
                <HeaderPillButton
                  label="Website ordering & payments"
                  icon={Globe}
                  onPress={() => router.push({ pathname: '/external-website-settings', params: { restaurantId: restaurant?._id } })}
                />
              </View>
            )}
          </FormFrame>
        </ScrollView>
      )}

      <SaveBar visible={dirty && !loading} saving={saving} errorCount={errorCount} onSave={save} onDiscard={() => setForm(saved)} />
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  pillText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.4 },
  subhead: {
    fontSize: 12,
    fontWeight: '800',
    color: Colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: 14,
    marginBottom: 2,
  },
  gap: { marginTop: 12 },
  noticeText: { fontSize: 13, lineHeight: 18, color: Colors.statusPending.text },
  noticeAction: { marginTop: 8, flexDirection: 'row' },
  footerLink: { flexDirection: 'row', justifyContent: 'center', marginTop: 4 },
});
