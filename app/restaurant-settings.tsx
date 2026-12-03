import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, Switch, ActivityIndicator, StyleSheet, RefreshControl, DeviceEventEmitter } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { ConfirmModal } from '../components/ConfirmModal';
import { Colors } from '../constants/colors';
import { RestaurantSettingsSkeleton } from '../components/Skeleton';
import { restaurantOwnerService, STORE_STATUS_CHANGED_EVENT } from '../services/restaurant-owner.service';
import { useAuth } from '../context/AuthContext';
import {
  acceptanceSummary,
  deliveryBasicsSummary,
  krifooAcceptanceFrom,
  krifooAcceptanceIssues,
  websiteStatus,
  zoneSummary,
} from '../utils/settingsSummary';
import { deliveryHoursSummary, toHoursDays } from '../utils/deliveryHours';
import { useToast } from '../context/ToastContext';
import {
  Store,
  Truck,
  MapPinned,
  CalendarClock,
  Wallet,
  Clock,
  Printer,
  Bell,
  CreditCard,
  Shield,
  FileText,
  Globe,
} from 'lucide-react-native';
import {
  DangerZone,
  SettingsNoResults,
  SettingsSectionData,
  SettingsSectionsGrid,
  SettingsTopBar,
  filterSections,
  settingsStyles as ss,
  useSettingsLayout,
} from '../components/settings/SettingsKit';

const STORE_TYPE_LABELS: Record<string, string> = {
  food_delivery_and_dining: 'Food & Dining',
  food_delivery: 'Delivery only',
  groceries: 'Groceries',
  meat_poultry: 'Meat & Poultry',
};

/** Maps a Stripe account status to a friendly label + badge tone. */
const payoutStatus = (s: string): { label: string; tone: 'success' | 'warning' | 'neutral' } => {
  const v = (s || '').toLowerCase();
  if (v === 'active' || v === 'enabled' || v === 'complete' || v === 'verified') return { label: 'Active', tone: 'success' };
  if (v === 'restricted' || v === 'rejected' || v === 'disabled') return { label: 'Action needed', tone: 'warning' };
  return { label: 'Pending', tone: 'warning' };
};

export default function RestaurantSettingsScreen() {
  const router = useRouter();
  const { logout } = useAuth();
  const { showToast } = useToast();
  const { isTablet, gutter } = useSettingsLayout();

  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [restaurantId, setRestaurantId] = useState('');
  const [store, setStore] = useState({
    name: 'My Store',
    city: '',
    isActive: true,
    type: 'food_delivery_and_dining',
    stripeStatus: 'pending',
  });
  /** Full profile, used for the one-line summaries under each setting */
  const [profile, setProfile] = useState<any>(null);
  const [timings, setTimings] = useState<any>(null);

  const [togglingActive, setTogglingActive] = useState(false);
  const [offlineConfirmVisible, setOfflineConfirmVisible] = useState(false);
  const [logoutModalVisible, setLogoutModalVisible] = useState(false);
  const loadedOnce = useRef(false);

  /* ── Data ─────────────────────────────────────────────────────────────── */

  const loadStoreSummary = useCallback(async () => {
    if (!loadedOnce.current) setLoading(true);
    try {
      const [res, timingRes] = await Promise.all([
        restaurantOwnerService.getRestaurantProfile(),
        restaurantOwnerService.getRestaurantTimings().catch(() => null),
      ]);
      if (timingRes?.success && timingRes.data) setTimings(timingRes.data);
      if (res.success && res.data) {
        const r = res.data;
        if (r._id) setRestaurantId(r._id);
        setProfile(r);
        setStore({
          name: r.restaurantName || 'My Store',
          city: r.address?.city || '',
          isActive: r.isActive ?? true,
          type: r.restaurantType || 'food_delivery_and_dining',
          stripeStatus: r.stripeAccountStatus || 'pending',
        });
        loadedOnce.current = true;
      }
    } catch (e) {
      console.error('Failed loading settings hub:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Refresh whenever the screen is shown, so edits made on sub-pages show up here.
  useFocusEffect(
    useCallback(() => {
      loadStoreSummary();
    }, [loadStoreSummary])
  );

  /* ── Actions ──────────────────────────────────────────────────────────── */

  const applyStoreActive = async (newVal: boolean) => {
    setTogglingActive(true);
    try {
      let res = await restaurantOwnerService.toggleRestaurantStatus(newVal);
      if (!res.success) res = await restaurantOwnerService.updateRestaurantProfile({ isActive: newVal });
      if (res.success) {
        const actual = res.data?.isActive !== undefined ? Boolean(res.data.isActive) : newVal;
        setStore((prev) => ({ ...prev, isActive: actual }));
        DeviceEventEmitter.emit(STORE_STATUS_CHANGED_EVENT, actual);
        showToast({
          title: actual ? 'Store is online' : 'Store is offline',
          message: actual ? 'Customers can see your menu and order again.' : 'Customers can’t place new orders.',
          type: 'success',
        });
      } else {
        showToast({ title: 'Update failed', message: res.message || 'Could not change store status.', type: 'error' });
      }
    } catch (e: any) {
      showToast({ title: 'Update failed', message: e?.message || 'Could not reach the server.', type: 'error' });
    } finally {
      setTogglingActive(false);
    }
  };

  const onToggleStore = (next: boolean) => {
    if (next) applyStoreActive(true);
    else setOfflineConfirmVisible(true); // taking the store offline is disruptive — confirm first
  };

  const handleLogoutConfirm = async () => {
    setLogoutModalVisible(false);
    await logout();
    router.replace('/login');
  };

  /* ── Content ──────────────────────────────────────────────────────────── */

  const payout = payoutStatus(store.stripeStatus);

  const acceptance = krifooAcceptanceFrom(profile);
  const acceptanceProblem = Object.keys(krifooAcceptanceIssues(acceptance)).length > 0;
  const site = websiteStatus(profile);

  const sections: SettingsSectionData[] = useMemo(
    () => [
      {
        key: 'store',
        title: 'Your store',
        items: [
          {
            key: 'profile',
            title: 'Store profile',
            subtitle: 'Name, business type, contact, address and account deletion',
            icon: Store,
            color: '#16A34A',
            bg: '#F0FDF4',
            keywords: 'restaurant identity logo phone email address notifications business type delete account close',
            onPress: () => router.push('/store-profile'),
          },
          {
            key: 'timings',
            title: 'Opening hours',
            subtitle: 'When your store is open',
            icon: Clock,
            color: '#9333EA',
            bg: '#F3E8FF',
            keywords: 'timings schedule open close delivery hours',
            onPress: () => router.push('/operational-timings'),
          },
        ],
      },
      {
        key: 'krifoo',
        title: 'Krifoo app orders',
        description: 'How customers order from you in the Krifoo app.',
        items: [
          {
            key: 'acceptance',
            title: 'Ordering & payments',
            subtitle: profile ? acceptanceSummary(acceptance) : 'Delivery, pickup, card, cash, table bookings',
            icon: Wallet,
            color: '#D97706',
            bg: '#FEF3C7',
            badge: acceptanceProblem ? { label: 'CHECK', tone: 'warning' } : undefined,
            keywords: 'order acceptance cod cash card payment pickup collection dining booking auto approve',
            onPress: () => router.push('/operation-settings'),
          },
          {
            key: 'delivery-zones',
            title: 'Delivery area',
            subtitle: profile ? zoneSummary(profile) : 'Distance and postcodes you deliver to',
            icon: MapPinned,
            color: '#0D9488',
            bg: '#CCFBF1',
            keywords: 'delivery zones postcode postal area radius zone distance miles',
            onPress: () => router.push('/delivery-zones'),
          },
          {
            key: 'delivery-hours',
            title: 'Delivery hours',
            subtitle: timings
              ? deliveryHoursSummary(timings.hasCustomDeliveryTimings === true, toHoursDays(timings.deliveryTimings))
              : 'When app customers can get delivery',
            icon: CalendarClock,
            color: '#2563EB',
            bg: '#DBEAFE',
            keywords: 'delivery hours times schedule window krifoo app',
            onPress: () => router.push({ pathname: '/delivery-hours', params: { channel: 'krifoo' } }),
          },
          {
            key: 'delivery',
            title: 'Delivery time & charges',
            subtitle: profile ? deliveryBasicsSummary(profile) : 'Delivery estimate, minimum order and what customers pay',
            icon: Truck,
            color: '#CA8A04',
            bg: '#FEF9C3',
            keywords: 'delivery settings fee charge minimum order time estimate',
            onPress: () => router.push('/delivery-settings'),
          },
        ],
      },
      {
        key: 'website',
        title: 'Your website',
        items: [
          {
            key: 'website',
            title: 'Website',
            subtitle: 'Publish, ordering, payments and delivery fees',
            icon: Globe,
            color: '#4F46E5',
            bg: '#EEF2FF',
            badge: profile ? site : undefined,
            keywords: 'external website domain brand delivery fees',
            onPress: () => router.push({ pathname: '/external-website-settings', params: { restaurantId } }),
          },
          {
            key: 'website-delivery-hours',
            title: 'Website delivery hours',
            subtitle: timings
              ? deliveryHoursSummary(timings.hasCustomExternalDeliveryTimings === true, toHoursDays(timings.externalDeliveryTimings))
              : 'When website customers can get delivery',
            icon: CalendarClock,
            color: '#4F46E5',
            bg: '#EEF2FF',
            keywords: 'website delivery hours times schedule window external',
            onPress: () => router.push({ pathname: '/delivery-hours', params: { channel: 'website' } }),
          },
        ],
      },
      {
        key: 'hardware',
        title: 'Printing & alerts',
        items: [
          {
            key: 'printer',
            title: 'Set up printer',
            subtitle: 'Bluetooth and LAN/Wifi printers',
            icon: Printer,
            color: '#0284C7',
            bg: '#E0F2FE',
            keywords: 'thermal pos receipt print',
            onPress: () => router.push({ pathname: '/printer-settings', params: { restaurantId } }),
          },
          {
            key: 'sound',
            title: 'Order alerts',
            subtitle: 'New-order buzzer, volume, repeat and vibration',
            icon: Bell,
            color: '#DC2626',
            bg: '#FEE2E2',
            keywords: 'sound buzz notification vibrate',
            onPress: () => router.push('/sound-settings'),
          },
        ],
      },
      {
        key: 'payments',
        title: 'Payments',
        items: [
          {
            key: 'payouts',
            title: 'Payouts',
            subtitle: 'Stripe account and bank settlements',
            icon: CreditCard,
            color: '#059669',
            bg: '#ECFDF5',
            badge: { label: payout.label.toUpperCase(), tone: payout.tone },
            keywords: 'stripe bank money settlement',
            onPress: () => router.push('/payout-settings'),
          },
        ],
      },
      {
        key: 'legal',
        title: 'Legal',
        items: [
          {
            key: 'terms',
            title: 'Terms & Conditions',
            subtitle: 'Krifoo partner service agreement',
            icon: FileText,
            color: Colors.textMuted,
            bg: Colors.cardSurface,
            onPress: () => router.push('/terms-conditions'),
          },
          {
            key: 'privacy',
            title: 'Privacy Policy',
            subtitle: 'How partner data is protected',
            icon: Shield,
            color: Colors.textMuted,
            bg: Colors.cardSurface,
            keywords: 'gdpr data',
            onPress: () => router.push('/privacy-policy'),
          },
        ],
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [router, restaurantId, profile, timings, payout.label, payout.tone]
  );

  const visible = filterSections(sections, query);
  const searching = query.trim().length > 0;

  return (
    <View style={ss.screen}>
      <SettingsTopBar query={query} onQueryChange={setQuery} />

      <ScrollView
        contentContainerStyle={[ss.scroll, { paddingHorizontal: gutter }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadStoreSummary();
            }}
            tintColor={Colors.primary}
            colors={[Colors.primary]}
          />
        }
      >
        <View style={ss.frame}>
          {loading ? (
            <RestaurantSettingsSkeleton />
          ) : (
            <>
              {/* Store hero with the online / offline switch */}
              {!searching && (
                <View style={[ss.hero, isTablet && ss.heroTablet]}>
                  <View style={ss.heroBody}>
                    <Text style={ss.heroTitle} numberOfLines={1}>
                      {store.name}
                    </Text>
                    <Text style={ss.heroSub} numberOfLines={1}>
                      {[store.city, STORE_TYPE_LABELS[store.type] || 'Store'].filter(Boolean).join(' · ')}
                    </Text>
                    <View style={ss.pillRow}>
                      <View
                        style={[ss.pill, { backgroundColor: store.isActive ? Colors.statusApproved.bg : Colors.cardSurface }]}
                      >
                        <View style={[ss.pillDot, { backgroundColor: store.isActive ? Colors.success : Colors.textSubtle }]} />
                        <Text style={[ss.pillText, { color: store.isActive ? Colors.statusApproved.text : Colors.textMuted }]}>
                          {store.isActive ? 'ONLINE' : 'OFFLINE'}
                        </Text>
                      </View>
                    </View>
                  </View>
                  <View style={styles.switchCol}>
                    {togglingActive ? (
                      <ActivityIndicator color={Colors.primary} style={styles.switchSpinner} />
                    ) : (
                      <Switch
                        value={store.isActive}
                        onValueChange={onToggleStore}
                        trackColor={{ false: Colors.cardBorder, true: Colors.success }}
                        thumbColor="#FFFFFF"
                        ios_backgroundColor={Colors.cardBorder}
                        accessibilityLabel={store.isActive ? 'Store is online. Turn off to go offline' : 'Store is offline. Turn on to go online'}
                      />
                    )}
                    <Text style={styles.switchLabel}>{store.isActive ? 'Accepting orders' : 'Paused'}</Text>
                  </View>
                </View>
              )}

              {visible.length ? (
                <SettingsSectionsGrid sections={visible} />
              ) : (
                <SettingsNoResults query={query} onClear={() => setQuery('')} />
              )}

              {!searching && (
                <>
                  <DangerZone
                    signOutLabel="Log out"
                    onSignOut={() => setLogoutModalVisible(true)}
                  />
                  <Text style={ss.version}>Krifoo Store Portal</Text>
                </>
              )}
            </>
          )}
        </View>
      </ScrollView>

      <ConfirmModal
        visible={offlineConfirmVisible}
        title="Take your store offline?"
        message="Customers won’t be able to see your menu or place new orders until you turn it back on."
        confirmText="Go offline"
        cancelText="Stay online"
        isDestructive
        onConfirm={() => {
          setOfflineConfirmVisible(false);
          applyStoreActive(false);
        }}
        onClose={() => setOfflineConfirmVisible(false)}
      />

      <ConfirmModal
        visible={logoutModalVisible}
        title="Log out?"
        message="You’ll need to sign in again to manage your store."
        confirmText="Log out"
        cancelText="Cancel"
        isDestructive
        onConfirm={handleLogoutConfirm}
        onClose={() => setLogoutModalVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  switchCol: { alignItems: 'center', gap: 4 },
  switchSpinner: { width: 51, height: 31 },
  switchLabel: { fontSize: 11, fontWeight: '700', color: Colors.textMuted },
});
