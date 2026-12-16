/**
 * Punto de entrada de la app.
 *
 * Antes era `expo-router/entry` a secas. Ahora también registra el manejador
 * del widget de Android: tiene que estar en el arranque del bundle, no en una
 * pantalla, porque Android despierta al widget con la app cerrada y entonces
 * no se monta ninguna pantalla.
 */

import 'expo-router/entry';
import { Platform } from 'react-native';
import { registerWidgetTaskHandler } from 'react-native-android-widget';

import { widgetTaskHandler } from './src/widget/taskHandler';

if (Platform.OS === 'android') {
  registerWidgetTaskHandler(widgetTaskHandler);
}
