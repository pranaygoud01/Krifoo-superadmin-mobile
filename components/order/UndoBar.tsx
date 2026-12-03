/**
 * Floating "N orders completed · Undo (5)" bar with a shrinking progress line.
 * Calls `onExpire` once when the countdown ends, or `onUndo` if tapped first.
 */
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Animated, Easing } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CheckCircle2, Undo2 } from 'lucide-react-native';

export function UndoBar({
  visible,
  message,
  seconds,
  onUndo,
  onExpire,
}: {
  visible: boolean;
  message: string;
  seconds: number;
  onUndo: () => void;
  onExpire: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [left, setLeft] = useState(seconds);
  const progress = useRef(new Animated.Value(1)).current;
  const doneRef = useRef(false);
  const expireRef = useRef(onExpire);
  expireRef.current = onExpire;

  useEffect(() => {
    if (!visible) return;
    doneRef.current = false;
    setLeft(seconds);
    progress.setValue(1);
    Animated.timing(progress, { toValue: 0, duration: seconds * 1000, easing: Easing.linear, useNativeDriver: false }).start();
    const started = Date.now();
    const tick = setInterval(() => {
      const remaining = Math.max(0, seconds - Math.floor((Date.now() - started) / 1000));
      setLeft(remaining);
      if (remaining === 0 && !doneRef.current) {
        doneRef.current = true;
        clearInterval(tick);
        expireRef.current();
      }
    }, 250);
    return () => clearInterval(tick);
  }, [visible, seconds, progress]);

  if (!visible) return null;
  return (
    <View style={[styles.wrap, { bottom: Math.max(insets.bottom, 12) + 12 }]} pointerEvents="box-none">
      <View style={styles.bar} accessibilityLiveRegion="polite">
        <CheckCircle2 size={18} color="#4ADE80" />
        <Text style={styles.text} numberOfLines={2}>
          {message}
        </Text>
        <TouchableOpacity
          style={styles.undo}
          onPress={() => {
            if (doneRef.current) return;
            doneRef.current = true;
            onUndo();
          }}
          accessibilityRole="button"
          accessibilityLabel={`Undo, ${left} seconds left`}
        >
          <Undo2 size={16} color="#11181C" />
          <Text style={styles.undoText}>Undo ({left})</Text>
        </TouchableOpacity>
        <Animated.View
          style={[styles.progress, { width: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, alignItems: 'center' },
  bar: {
    width: '100%',
    maxWidth: 560,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingLeft: 14,
    paddingRight: 10,
    borderRadius: 14,
    backgroundColor: '#11181C',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  text: { flex: 1, fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  undo: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: '#FFFFFF' },
  undoText: { fontSize: 14, fontWeight: '800', color: '#11181C' },
  progress: { position: 'absolute', left: 0, bottom: 0, height: 3, backgroundColor: '#4ADE80' },
});
