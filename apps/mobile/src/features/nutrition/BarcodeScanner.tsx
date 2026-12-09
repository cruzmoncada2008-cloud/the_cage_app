/**
 * Leer el código de barras de un producto con la cámara.
 *
 * Avisa una sola vez por apertura y solo con un código válido: la cámara lee
 * el mismo código muchas veces por segundo, y a veces un dígito mal.
 */

import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { haptic } from '@/lib/motion';
import { isValidBarcode } from '@/lib/nutrition';
import { color, radius, space } from '@/theme/tokens';

export function BarcodeScanner({
  onCode,
  onCancel,
}: {
  onCode: (code: string) => void;
  onCancel: () => void;
}) {
  const [permission, request] = useCameraPermissions();
  const done = useRef(false);

  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain) void request();
  }, [permission, request]);

  const cancel = (
    <Pressable onPress={onCancel} accessibilityRole="button" hitSlop={8} style={styles.cancel}>
      <Text style={styles.link}>Cancelar</Text>
    </Pressable>
  );

  if (!permission) return null;

  if (!permission.granted) {
    return (
      <View style={styles.box}>
        <Text style={styles.help}>Para escanear, The Cage necesita permiso para usar la cámara.</Text>
        <Pressable
          onPress={() => (permission.canAskAgain ? void request() : void Linking.openSettings())}
          accessibilityRole="button"
          hitSlop={8}
        >
          <Text style={styles.link}>{permission.canAskAgain ? 'Dar permiso' : 'Abrir ajustes'}</Text>
        </Pressable>
        {cancel}
      </View>
    );
  }

  return (
    <View style={styles.box}>
      <View style={styles.camera}>
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a'] }}
          onBarcodeScanned={({ data }) => {
            if (done.current || !isValidBarcode(data)) return;
            done.current = true;
            haptic.success();
            onCode(data);
          }}
        />
        <View style={styles.frame} pointerEvents="none" />
      </View>
      <Text style={styles.help}>Apunta al código de barras del empaque.</Text>
      <Text style={styles.credit}>Productos de Open Food Facts (ODbL)</Text>
      {cancel}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: space.sm, alignItems: 'center' },
  camera: {
    width: '100%',
    height: 260,
    borderRadius: radius.card,
    overflow: 'hidden',
    backgroundColor: '#000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  frame: {
    width: '78%',
    height: 110,
    borderWidth: 2,
    borderColor: color.accent,
    borderRadius: radius.chip,
  },
  help: { color: color.textMuted, fontSize: 13, textAlign: 'center' },
  credit: { color: color.textFaint, fontSize: 11, textAlign: 'center' },
  link: { color: color.accent, fontSize: 14 },
  cancel: { paddingVertical: space.xs },
});
