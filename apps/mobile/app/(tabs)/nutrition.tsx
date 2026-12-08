/**
 * Comida: lo que el atleta come contra sus metas del día. El coach lo ve en la
 * ficha de cada atleta (pestaña Clientes), no aquí.
 */

import { ScrollView, StyleSheet } from 'react-native';

import { Screen } from '@/components/Screen';
import { DayView } from '@/features/nutrition/DayView';
import { useAuth } from '@/stores/auth';
import { space } from '@/theme/tokens';

export default function NutritionScreen() {
  const user = useAuth((s) => s.user);
  return (
    <Screen title="COMIDA" subtitle="Lo que comes contra tu meta del día">
      <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
        {user ? <DayView athleteId={user.id} /> : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { padding: space.lg, paddingTop: 0, paddingBottom: space.xxl },
});
