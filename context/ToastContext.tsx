/**
 * App-wide toast ("snackbar"). Same API as before: showToast({ title, message, type, duration, action }).
 *
 * Design: a compact dark bar at the bottom (above the tab bar on tab screens), so it never blends
 * into the white cards behind it. The type shows as a coloured icon; a thin line shows how long it
 * stays. Tap or swipe down to dismiss. Errors stay longer than successes so they aren't missed.
 * Screen readers announce every toast.
 */
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  PanResponder,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSegments } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { CheckCircle2, XCircle, Info, AlertTriangle } from 'lucide-react-native';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastAction {
  label: string;
  onPress: () => void;
}

export interface ToastOptions {
  message: string;
  type?: ToastType;
  title?: string;
  /** ms; 0 = stays until dismissed. Defaults by type (see DEFAULT_DURATION). */
  duration?: number;
  action?: ToastAction;
  bottomOffset?: number;
}

interface ToastContextType {
  showToast: (options: ToastOptions) => void;
  hideToast: () => void;
}

const ToastContext = createContext<ToastContextType>({
  showToast: () => {},
  hideToast: () => {},
});

/** How long each type stays by default: problems need more reading time than confirmations. */
export const DEFAULT_DURATION: Record<ToastType, number> = {
  success: 3000,
  info: 3500,
  warning: 4500,
  error: 5000,
};

const THEME: Record<ToastType, { color: string; Icon: typeof Info; label: string }> = {
  success: { color: '#4ADE80', Icon: CheckCircle2, label: 'Success' },
  error: { color: '#F87171', Icon: XCircle, label: 'Error' },
  warning: { color: '#FBBF24', Icon: AlertTriangle, label: 'Warning' },
  info: { color: '#60A5FA', Icon: Info, label: 'Info' },
};

const OFFSCREEN = 160;

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [visible, setVisible] = useState(false);
  const [toast, setToast] = useState<ToastOptions & { id: number }>({ id: 0, message: '', type: 'info' });
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();
  const segments = useSegments();
  const isTabBarRoute = Array.isArray(segments) && segments[0] === '(tabs)';

  const translateY = useRef(new Animated.Value(OFFSCREEN)).current;
  const dragY = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const progress = useRef(new Animated.Value(1)).current;

  const clearTimer = () => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
  };

  const hideToast = useCallback(() => {
    clearTimer();
    progress.stopAnimation();
    Animated.parallel([
      Animated.timing(translateY, { toValue: OFFSCREEN, duration: 200, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 0, duration: 160, useNativeDriver: true }),
    ]).start(() => {
      setVisible(false);
      dragY.setValue(0);
    });
  }, [translateY, opacity, progress, dragY]);

  const showToast = useCallback(
    ({ message, type = 'info', title = '', duration, action, bottomOffset }: ToastOptions) => {
      clearTimer();
      const ms = duration ?? DEFAULT_DURATION[type];
      setToast((prev) => ({ id: prev.id + 1, message, type, title, duration: ms, action, bottomOffset }));
      setVisible(true);
      dragY.setValue(0);

      try {
        if (Platform.OS !== 'web') {
          if (type === 'success') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          else if (type === 'error') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
          else if (type === 'warning') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
          else Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        }
      } catch {
        // haptics not available
      }
      AccessibilityInfo.announceForAccessibility?.([title, message].filter(Boolean).join('. '));

      // Above the tab bar on tab screens; just above the home indicator elsewhere.
      const offset =
        bottomOffset !== undefined
          ? bottomOffset
          : isTabBarRoute
            ? (insets.bottom > 0 ? insets.bottom : 8) + 68
            : Math.max(insets.bottom, 12) + 12;

      Animated.parallel([
        Animated.spring(translateY, { toValue: -offset, damping: 22, mass: 0.8, stiffness: 180, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }),
      ]).start();

      progress.stopAnimation();
      progress.setValue(1);
      if (ms > 0) {
        Animated.timing(progress, { toValue: 0, duration: ms, easing: Easing.linear, useNativeDriver: false }).start();
        timeoutRef.current = setTimeout(hideToast, ms);
      }
    },
    [isTabBarRoute, insets.bottom, translateY, opacity, progress, dragY, hideToast]
  );

  useEffect(() => () => clearTimer(), []);

  // Swipe down to dismiss
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_, g) => dragY.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > 40 || g.vy > 0.8) hideToastRef.current();
        else Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start();
      },
    })
  ).current;
  const hideToastRef = useRef(hideToast);
  hideToastRef.current = hideToast;

  const type = toast.type || 'info';
  const theme = THEME[type];
  const { Icon } = theme;
  const hasTitle = Boolean(toast.title);

  return (
    <ToastContext.Provider value={{ showToast, hideToast }}>
      {children}
      {visible && (
        <Animated.View
          pointerEvents="box-none"
          style={[styles.wrapper, { opacity, transform: [{ translateY: Animated.add(translateY, dragY) }] }]}
        >
          <View style={styles.card} {...pan.panHandlers}>
            <TouchableOpacity
              style={styles.body}
              activeOpacity={0.85}
              onPress={hideToast}
              accessibilityRole="alert"
              accessibilityLiveRegion={type === 'error' ? 'assertive' : 'polite'}
              accessibilityLabel={`${theme.label}. ${[toast.title, toast.message].filter(Boolean).join('. ')}`}
              accessibilityHint="Tap to dismiss"
            >
              <View style={[styles.iconRing, { backgroundColor: `${theme.color}22` }]}>
                <Icon size={18} color={theme.color} strokeWidth={2.4} />
              </View>
              <View style={styles.texts}>
                {hasTitle ? (
                  <Text style={styles.title} numberOfLines={2}>
                    {toast.title}
                  </Text>
                ) : null}
                {toast.message ? (
                  <Text style={[styles.message, !hasTitle && styles.messageOnly]} numberOfLines={3}>
                    {toast.message}
                  </Text>
                ) : null}
              </View>
            </TouchableOpacity>

            {toast.action ? (
              <TouchableOpacity
                style={styles.action}
                onPress={() => {
                  toast.action?.onPress();
                  hideToast();
                }}
                activeOpacity={0.8}
                accessibilityRole="button"
              >
                <Text style={styles.actionText} numberOfLines={1}>
                  {toast.action.label}
                </Text>
              </TouchableOpacity>
            ) : null}

            {toast.duration ? (
              <Animated.View
                style={[
                  styles.progress,
                  { backgroundColor: theme.color, width: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) },
                ]}
              />
            ) : null}
          </View>
        </Animated.View>
      )}
    </ToastContext.Provider>
  );
};

export const useToast = () => useContext(ToastContext);

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    paddingHorizontal: 12,
    zIndex: 99999,
    elevation: 99,
  },
  card: {
    width: '100%',
    maxWidth: 520,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#11181C',
    borderRadius: 14,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 14,
    elevation: 10,
  },
  body: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingLeft: 12, paddingRight: 8 },
  iconRing: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  texts: { flex: 1, gap: 2 },
  title: { fontSize: 14, fontWeight: '800', color: '#FFFFFF', letterSpacing: -0.1 },
  message: { fontSize: 13, lineHeight: 18, color: '#C6CBD1' },
  messageOnly: { fontSize: 14, fontWeight: '600', color: '#FFFFFF' },
  action: { marginRight: 10, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: '#FFFFFF' },
  actionText: { fontSize: 13, fontWeight: '800', color: '#11181C' },
  progress: { position: 'absolute', left: 0, bottom: 0, height: 3, opacity: 0.9 },
});
