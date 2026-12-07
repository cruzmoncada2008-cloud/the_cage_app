// Los tipos de Expo (entre ellos los estilos de transicion y animacion:
// `transitionProperty`, `animationName`...). Los carga tambien `expo-env.d.ts`,
// pero ese lo genera `expo start` y esta en .gitignore: en CI no existe y el
// typecheck fallaba. Este si se versiona.
/// <reference types="expo/types" />
