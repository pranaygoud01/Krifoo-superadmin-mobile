/**
 * A scrolling list whose rows can be dragged into a new order by their handle.
 * Rows have a fixed height. While dragging, the other rows slide out of the way, and the list
 * scrolls when the row is held near the top or bottom edge. `onReorder` gets the new id order
 * when the row is dropped.
 *
 * Usage: renderItem receives a `handle` element to place in the row (the part you drag by).
 * Built on react-native-gesture-handler + reanimated (needs GestureHandlerRootView at the root).
 */
import React, { useCallback, useEffect, useMemo } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector, ScrollView as GHScrollView } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  scrollTo,
  useAnimatedRef,
  useAnimatedStyle,
  useFrameCallback,
  useScrollOffset,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { GripVertical } from 'lucide-react-native';
import { Colors } from '../../constants/colors';
import { indexForOffset, movePosition, orderFrom, positionsFrom, type Positions } from '../../utils/sortable';

const AnimatedScrollView = Animated.createAnimatedComponent(GHScrollView);
const EDGE = 70; // px from the viewport edge where auto-scroll starts
const SCROLL_STEP = 9; // px per frame

type Props<T> = {
  data: T[];
  keyOf: (item: T) => string;
  /** Height of each row, gap included */
  rowHeight: number;
  renderItem: (item: T, info: { index: number; handle: React.ReactNode; dragging: boolean }) => React.ReactNode;
  onReorder: (ids: string[]) => void;
  /** Rendered above the rows (scrolls with them) */
  header?: React.ReactNode;
  contentContainerStyle?: StyleProp<ViewStyle>;
  /** Label for the drag handle, read by screen readers ("Drag Biryani") */
  handleLabel?: (item: T) => string;
};

export function SortableList<T>({ data, keyOf, rowHeight, renderItem, onReorder, header, contentContainerStyle, handleLabel }: Props<T>) {
  const ids = useMemo(() => data.map(keyOf), [data, keyOf]);
  const idsKey = ids.join('|');

  const scrollRef = useAnimatedRef<any>();
  const scrollY = useScrollOffset(scrollRef);
  const positions = useSharedValue<Positions>(positionsFrom(ids));
  const activeId = useSharedValue<string | null>(null);
  const startTop = useSharedValue(0);
  const startScroll = useSharedValue(0);
  const translation = useSharedValue(0);
  const dragTop = useSharedValue(0);
  const viewportHeight = useSharedValue(0);
  const headerHeight = useSharedValue(0);
  const count = useSharedValue(ids.length);

  // New data from outside (sort buttons, "Move to"): lay the rows out again
  useEffect(() => {
    positions.value = positionsFrom(ids);
    count.value = ids.length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey]);

  const commit = useCallback((p: Positions) => onReorder(orderFrom(p)), [onReorder]);
  const pickUp = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  }, []);

  // Keep the dragged row under the finger and other rows out of its way
  const follow = () => {
    'worklet';
    const id = activeId.value;
    if (!id) return;
    dragTop.value = startTop.value + translation.value + (scrollY.value - startScroll.value);
    const to = indexForOffset(dragTop.value, rowHeight, count.value);
    if (to !== positions.value[id]) positions.value = movePosition(positions.value, id, to);
  };

  // Auto-scroll while a row is held near an edge
  useFrameCallback(() => {
    if (!activeId.value) return;
    const yInView = headerHeight.value + dragTop.value - scrollY.value;
    const maxScroll = Math.max(0, headerHeight.value + count.value * rowHeight - viewportHeight.value + 40);
    let next = scrollY.value;
    if (yInView < EDGE) next = Math.max(0, scrollY.value - SCROLL_STEP);
    else if (yInView + rowHeight > viewportHeight.value - EDGE) next = Math.min(maxScroll, scrollY.value + SCROLL_STEP);
    if (next !== scrollY.value) {
      scrollTo(scrollRef, 0, next, false);
      follow();
    }
  });

  return (
    <AnimatedScrollView
      ref={scrollRef}
      contentContainerStyle={contentContainerStyle}
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={16}
      onLayout={(e: LayoutChangeEvent) => {
        viewportHeight.value = e.nativeEvent.layout.height;
      }}
    >
      <View
        onLayout={(e) => {
          headerHeight.value = e.nativeEvent.layout.y + e.nativeEvent.layout.height;
        }}
      >
        {header}
      </View>
      <View style={{ height: ids.length * rowHeight }}>
        {data.map((item, index) => {
          const id = ids[index];
          return (
            <SortableRow
              key={id}
              id={id}
              rowHeight={rowHeight}
              positions={positions}
              activeId={activeId}
              dragTop={dragTop}
              startTop={startTop}
              startScroll={startScroll}
              scrollY={scrollY}
              translation={translation}
              follow={follow}
              onPickUp={pickUp}
              onDrop={commit}
              handleLabel={handleLabel?.(item)}
              render={(handle, dragging) => renderItem(item, { index, handle, dragging })}
            />
          );
        })}
      </View>
    </AnimatedScrollView>
  );
}

function SortableRow({
  id,
  rowHeight,
  positions,
  activeId,
  dragTop,
  startTop,
  startScroll,
  scrollY,
  translation,
  follow,
  onPickUp,
  onDrop,
  handleLabel,
  render,
}: {
  id: string;
  rowHeight: number;
  positions: SharedValue<Positions>;
  activeId: SharedValue<string | null>;
  dragTop: SharedValue<number>;
  startTop: SharedValue<number>;
  startScroll: SharedValue<number>;
  scrollY: SharedValue<number>;
  translation: SharedValue<number>;
  follow: () => void;
  onPickUp: () => void;
  onDrop: (p: Positions) => void;
  handleLabel?: string;
  render: (handle: React.ReactNode, dragging: boolean) => React.ReactNode;
}) {
  const [dragging, setDragging] = React.useState(false);
  const settling = useSharedValue(false);
  const settleTop = useSharedValue(0);

  const pan = Gesture.Pan()
    .minDistance(1)
    .onStart(() => {
      activeId.value = id;
      startTop.value = (positions.value[id] ?? 0) * rowHeight;
      startScroll.value = scrollY.value;
      translation.value = 0;
      dragTop.value = startTop.value;
      runOnJS(setDragging)(true);
      runOnJS(onPickUp)();
    })
    .onUpdate((e) => {
      translation.value = e.translationY;
      follow();
    })
    .onFinalize(() => {
      if (activeId.value !== id) return;
      const finalTop = (positions.value[id] ?? 0) * rowHeight;
      settleTop.value = dragTop.value;
      settling.value = true;
      activeId.value = null;
      settleTop.value = withTiming(finalTop, { duration: 160 }, () => {
        settling.value = false;
      });
      runOnJS(setDragging)(false);
      runOnJS(onDrop)(positions.value);
    });

  const style = useAnimatedStyle(() => {
    const isActive = activeId.value === id;
    const top = isActive
      ? dragTop.value
      : settling.value
        ? settleTop.value
        : withSpring((positions.value[id] ?? 0) * rowHeight, { damping: 22, stiffness: 260, mass: 0.6 });
    return {
      top,
      zIndex: isActive || settling.value ? 10 : 0,
      transform: [{ scale: withTiming(isActive ? 1.02 : 1, { duration: 120 }) }],
      shadowOpacity: withTiming(isActive ? 0.18 : 0, { duration: 120 }),
      elevation: isActive ? 8 : 0,
    };
  });

  const handle = (
    <GestureDetector gesture={pan}>
      <View style={styles.handle} accessibilityLabel={handleLabel} accessibilityHint="Drag up or down to change the order" hitSlop={8}>
        <GripVertical size={20} color={dragging ? Colors.primary : Colors.textSubtle} />
      </View>
    </GestureDetector>
  );

  return <Animated.View style={[styles.row, { height: rowHeight }, style]}>{render(handle, dragging)}</Animated.View>;
}

const styles = StyleSheet.create({
  row: {
    position: 'absolute',
    left: 0,
    right: 0,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 12,
  },
  handle: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
});
