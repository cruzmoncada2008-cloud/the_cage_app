/**
 * Progreso del atleta: su fuerza, su volumen y qué músculos trabaja. El coach
 * ve lo mismo dentro de la ficha de cada atleta (pestaña Clientes).
 */

import { ScrollView, StyleSheet } from "react-native";

import { Screen } from "@/components/Screen";
import { ProgressPanel } from "@/features/progress/ProgressPanel";
import { useAuth } from "@/stores/auth";
import { space } from "@/theme/tokens";

export default function ProgressScreen() {
  const user = useAuth((s) => s.user);
  return (
    <Screen
      title="PROGRESO"
      subtitle="Todas tus sesiones terminadas, de todos tus bloques"
    >
      <ScrollView contentContainerStyle={styles.list}>
        {user ? <ProgressPanel athleteId={user.id} /> : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { padding: space.lg, paddingTop: 0, paddingBottom: space.xxl },
});
