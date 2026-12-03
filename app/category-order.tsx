import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Image } from 'expo-image';
import { Info, ArrowUpToLine, ArrowDownToLine, EyeOff, ListOrdered, MoreVertical } from 'lucide-react-native';
import { ScreenHeader } from '../components/ScreenHeader';
import { BottomSheet } from '../components/ui/BottomSheet';
import { SortableList } from '../components/ui/SortableList';
import { Colors } from '../constants/colors';
import { useToast } from '../context/ToastContext';
import { categoryService } from '../services/category.service';
import { resolveMediaImageSource } from '../services/image.helper';
import { Category } from '../types';
import { ORDER_STORE_TYPES, byMostItems, byName, customerOrder, itemsFor, moveTo, type OrderStoreType } from '../utils/categoryOrder';
import {
  ErrorView,
  Field,
  LoadingState,
  Notice,
  PrimaryButton,
  SAVE_BAR_SPACE,
  SaveBar,
  Segmented,
  formStyles,
  useFormLayout,
  useUnsavedChangesGuard,
} from '../components/settings/FormKit';

/**
 * Category order: the order customers see categories in on each Home tab (Food, Grocery, Meat & Poultry).
 * Each store type has its own order and lists the categories for that type (its own or "All stores").
 * Drag a row by its handle; the ⋮ button moves it straight to the top, bottom or a position.
 * Backend: GET /api/admin/categories (sortOrders + per-type counts), PUT /api/admin/categories/order.
 */

const ROW_HEIGHT = 72; // 64 card + 8 gap
type Orders = Record<OrderStoreType, string[]>;
const EMPTY_ORDERS: Orders = { food: [], grocery: [], meat_poultry: [] };
const itemsLabel = (n: number) => `${n} item${n === 1 ? '' : 's'}`;

export default function CategoryOrderScreen() {
  const { showToast } = useToast();
  const { gutter } = useFormLayout();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [byId, setById] = useState<Record<string, Category>>({});
  const [storeType, setStoreType] = useState<OrderStoreType>('food');
  const [orders, setOrders] = useState<Orders>(EMPTY_ORDERS);
  const [saved, setSaved] = useState<Orders>(EMPTY_ORDERS);
  const [moving, setMoving] = useState<Category | null>(null);
  const [positionText, setPositionText] = useState('');

  const changedTypes = ORDER_STORE_TYPES.map((t) => t.value).filter((t) => orders[t].join() !== saved[t].join());
  const dirty = changedTypes.length > 0;
  useUnsavedChangesGuard(dirty);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await categoryService.getCategories();
      if (res.success && res.data) {
        const all = res.data;
        setById(Object.fromEntries(all.map((c) => [c._id, c])));
        const next = Object.fromEntries(
          ORDER_STORE_TYPES.map(({ value }) => [value, customerOrder(all, value).map((c) => c._id)])
        ) as Orders;
        setOrders(next);
        setSaved(next);
      } else {
        setLoadError(res.message || 'Categories could not be loaded.');
      }
    } catch (e: any) {
      setLoadError(e?.message || 'Could not reach the server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const ids = orders[storeType];
  const list = useMemo(() => ids.map((id) => byId[id]).filter(Boolean), [ids, byId]);
  const setIds = (next: string[]) => setOrders((prev) => ({ ...prev, [storeType]: next }));
  const moveId = (id: string, to: number) => setIds(moveTo(ids, ids.indexOf(id), to));

  const save = async () => {
    setSaving(true);
    try {
      // One request per store type that changed
      for (const t of changedTypes) {
        const res = await categoryService.saveCategoryOrder(t, orders[t]);
        if (!res.success) throw new Error(res.message || 'Please try again.');
        setSaved((prev) => ({ ...prev, [t]: orders[t] }));
      }
      const names = changedTypes.map((t) => ORDER_STORE_TYPES.find((o) => o.value === t)?.label).join(' and ');
      showToast({ title: 'Order saved', message: `Customers see the new ${names} order now.`, type: 'success' });
    } catch (e: any) {
      showToast({ title: 'Order not saved', message: e?.message || 'Could not reach the server.', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const openMove = (c: Category) => {
    setMoving(c);
    setPositionText(String(ids.indexOf(c._id) + 1));
  };
  const typed = parseInt(positionText, 10);
  const typedValid = Number.isInteger(typed) && typed >= 1 && typed <= ids.length;
  const meta = ORDER_STORE_TYPES.find((t) => t.value === storeType)!;

  const header = (
    <View style={styles.header}>
      <Segmented<OrderStoreType>
        value={storeType}
        onChange={setStoreType}
        options={ORDER_STORE_TYPES.map((t) => ({
          value: t.value,
          label: orders[t.value].join() !== saved[t.value].join() ? `${t.label} •` : t.label,
        }))}
      />
      <Notice tone="info" icon={Info}>
        {`The order customers see on the app’s ${meta.tab} tab. Drag a category by its handle, or tap ⋮ to move it straight to a position.`}
      </Notice>
      <View style={styles.quick}>
        <PrimaryButton
          label="Most items first"
          icon={ListOrdered}
          tone="secondary"
          onPress={() => setIds(byMostItems(list, storeType).map((c) => c._id))}
          style={styles.flex}
        />
        <PrimaryButton label="A–Z" tone="secondary" onPress={() => setIds(byName(list).map((c) => c._id))} style={styles.flex} />
      </View>
      <Text style={styles.count}>{`${ids.length} categories for ${meta.label}`}</Text>
    </View>
  );

  return (
    <View style={formStyles.screen}>
      <ScreenHeader title="Category order" subtitle="The order customers see" />
      {loading ? (
        <LoadingState label="Loading categories…" />
      ) : loadError ? (
        <ErrorView message={loadError} onRetry={load} />
      ) : (
        <SortableList
          key={storeType}
          data={list}
          keyOf={(c) => c._id}
          rowHeight={ROW_HEIGHT}
          onReorder={setIds}
          header={header}
          contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: 16, paddingBottom: SAVE_BAR_SPACE }}
          handleLabel={(c) => `Drag ${c.categoryName}`}
          renderItem={(item, { index, handle, dragging }) => {
            const img = resolveMediaImageSource(item.imageUrl);
            const count = itemsFor(item, storeType);
            return (
              <View style={[styles.card, dragging && styles.cardDragging, (!item.isActive || !count) && !dragging && styles.cardMuted]}>
                {handle}
                <Text style={styles.position}>{index + 1}</Text>
                <View style={styles.thumb}>
                  {img ? (
                    <Image source={img} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" />
                  ) : (
                    <Text style={styles.thumbInitial}>{(item.categoryName || '?').charAt(0).toUpperCase()}</Text>
                  )}
                </View>
                <View style={styles.info}>
                  <Text style={styles.name} numberOfLines={1}>
                    {item.categoryName}
                  </Text>
                  <View style={styles.metaRow}>
                    <Text style={styles.meta}>{itemsLabel(count)}</Text>
                    {!item.isActive ? (
                      <View style={styles.tag}>
                        <EyeOff size={10} color={Colors.textMuted} />
                        <Text style={styles.tagText}>Hidden</Text>
                      </View>
                    ) : !count ? (
                      <Text style={styles.meta}>· not shown, no items</Text>
                    ) : null}
                  </View>
                </View>
                <TouchableOpacity
                  style={styles.more}
                  onPress={() => openMove(item)}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.categoryName}, position ${index + 1}. Move to another position`}
                >
                  <MoreVertical size={18} color={Colors.textMuted} />
                </TouchableOpacity>
              </View>
            );
          }}
        />
      )}

      <SaveBar
        visible={dirty && !loading}
        saving={saving}
        onSave={save}
        saveLabel={changedTypes.length > 1 ? `Save ${changedTypes.length} orders` : 'Save order'}
        onDiscard={() => setOrders(saved)}
      />

      <BottomSheet
        visible={!!moving}
        title={moving ? `Move ${moving.categoryName}` : ''}
        subtitle={moving ? `${meta.label}: position ${ids.indexOf(moving._id) + 1} of ${ids.length}` : ''}
        onClose={() => setMoving(null)}
        footer={
          <View style={styles.sheetFooter}>
            <PrimaryButton label="Cancel" tone="secondary" onPress={() => setMoving(null)} style={styles.flex} />
            <PrimaryButton
              label={typedValid ? `Move to ${typed}` : 'Move'}
              disabled={!typedValid}
              onPress={() => {
                if (moving && typedValid) moveId(moving._id, typed - 1);
                setMoving(null);
              }}
              style={styles.flex}
            />
          </View>
        }
      >
        <View style={styles.sheetBody}>
          <View style={styles.quick}>
            <PrimaryButton
              label="Move to top"
              icon={ArrowUpToLine}
              tone="secondary"
              onPress={() => {
                if (moving) moveId(moving._id, 0);
                setMoving(null);
              }}
              style={styles.flex}
            />
            <PrimaryButton
              label="Move to bottom"
              icon={ArrowDownToLine}
              tone="secondary"
              onPress={() => {
                if (moving) moveId(moving._id, ids.length - 1);
                setMoving(null);
              }}
              style={styles.flex}
            />
          </View>
          <Field
            label="Or choose a position"
            value={positionText}
            onChangeText={(t) => setPositionText(t.replace(/\D/g, ''))}
            keyboardType="number-pad"
            placeholder="1"
            hint={`1 is first. Up to ${ids.length}.`}
            error={positionText && !typedValid ? `Enter a number from 1 to ${ids.length}.` : undefined}
          />
        </View>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { gap: 12, marginBottom: 12 },
  quick: { flexDirection: 'row', gap: 10 },
  count: { fontSize: 12, fontWeight: '800', color: Colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5 },
  card: {
    height: ROW_HEIGHT - 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingRight: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    backgroundColor: Colors.background,
  },
  cardDragging: { borderColor: Colors.primary, borderWidth: 1.5 },
  cardMuted: { opacity: 0.6 },
  position: { width: 26, textAlign: 'center', fontSize: 14, fontWeight: '800', color: Colors.primary },
  thumb: {
    width: 44,
    height: 44,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: Colors.cardSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbInitial: { fontSize: 18, fontWeight: '800', color: Colors.primary },
  info: { flex: 1, marginLeft: 4 },
  name: { fontSize: 15, fontWeight: '800', color: Colors.text },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  meta: { fontSize: 12, color: Colors.textMuted },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, backgroundColor: Colors.cardSurface },
  tagText: { fontSize: 11, fontWeight: '700', color: Colors.textMuted },
  more: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  sheetFooter: { flex: 1, flexDirection: 'row', gap: 10 },
  sheetBody: { gap: 14 },
});
