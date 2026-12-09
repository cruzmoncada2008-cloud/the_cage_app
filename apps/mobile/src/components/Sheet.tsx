/**
 * Hoja inferior que se cierra arrastrándola hacia abajo.
 *
 * La misma mecánica que la hoja de desviación del entreno: basta un golpe
 * corto (decide la velocidad, no solo la distancia), la velocidad del dedo
 * pasa al resorte, arriba se resiste y el fondo sale del mismo valor que la
 * hoja, así que siempre van juntos.
 *
 * El contenido recibe `close(then?)`: aplica `then` en el acto (mismo
 * instante que la vibración) y baja la hoja; `onClose` llega cuando terminó.
 */

import { type ReactNode, useCallback, useLayoutEffect, useMemo } from 'react';
import { Dimensions, KeyboardAvoidingView, Modal, Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { EASE_OUT, EASE_SHEET, haptic, project, rubberband } from '@/lib/motion';
import { color, radius, space } from '@/theme/tokens';

export type CloseSheet = (then?: () => void) => void;

export function Sheet({
  visible,
  onClose,
  children,
}: {
  visible: boolean;
  /** Se llama cuando la hoja ya terminó de bajar: ahí se desmonta. */
  onClose: () => void;
  children: (close: CloseSheet) => ReactNode;
}) {
  const y = useSharedValue(Dimensions.get('window').height);
  const startY = useSharedValue(0);
  const height = useSharedValue(600);

  const close = useCallback<CloseSheet>(
    (then) => {
      then?.();
      // La salida, algo más rápida que la entrada: ya terminó aquí.
      y.set(
        withTiming(height.get(), { duration: 220, easing: EASE_OUT }, (finished) => {
          if (finished) scheduleOnRN(onClose);
        }),
      );
    },
    [y, height, onClose],
  );

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-10, 10])
        .onStart(() => {
          cancelAnimation(y);
          startY.set(y.get());
        })
        .onUpdate((e) => {
          const next = startY.get() + e.translationY;
          y.set(next >= 0 ? next : rubberband(next, height.get()));
        })
        .onEnd((e) => {
          if (y.get() + project(e.velocityY) > height.get() * 0.4) {
            y.set(
              withSpring(
                height.get(),
                { duration: 300, dampingRatio: 1, velocity: e.velocityY, overshootClamping: true },
                (finished) => {
                  if (finished) scheduleOnRN(onClose);
                },
              ),
            );
          } else {
            y.set(withSpring(0, { duration: 300, dampingRatio: 0.8, velocity: e.velocityY }));
            scheduleOnRN(haptic.commit);
          }
        }),
    [y, startY, height, onClose],
  );

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(y.get(), [0, height.get()], [1, 0], Extrapolation.CLAMP),
  }));

  // Antes de pintar, no en useEffect: si el hilo de JS va cargado, el efecto
  // llega tarde y la hoja se queda escondida un instante.
  useLayoutEffect(() => {
    if (visible) y.set(withTiming(0, { duration: 300, easing: EASE_SHEET }));
  }, [visible, y]);

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={() => close()}>
      {/* En Android un Modal es otra ventana: los gestos necesitan su propia raíz. */}
      <GestureHandlerRootView style={styles.lift}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]} />
        <KeyboardAvoidingView style={styles.lift} behavior="padding">
          <Pressable style={styles.lift} onPress={() => close()} accessibilityLabel="Cerrar" />
          <GestureDetector gesture={pan}>
            <Animated.View
              onLayout={(e) => height.set(e.nativeEvent.layout.height)}
              style={[styles.sheet, sheetStyle]}
            >
              <View style={styles.grabber} />
              <View style={styles.body}>{children(close)}</View>
            </Animated.View>
          </GestureDetector>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  lift: { flex: 1 },
  backdrop: { backgroundColor: 'rgba(10,10,10,0.72)' },
  sheet: {
    backgroundColor: color.bgRaised,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderTopWidth: 1,
    borderColor: color.border,
  },
  grabber: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: color.border,
    alignSelf: 'center',
    marginTop: space.md,
  },
  body: { padding: space.lg, paddingBottom: space.xxl, gap: space.md },
});
