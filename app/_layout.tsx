import { Stack } from 'expo-router';
import { ThemeProvider, useTheme } from '../components/ui/ThemeProvider';
import { StartupIntro } from '../components/ui/StartupIntro';

function AppShell() {
  const theme = useTheme();

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.colors.bg } }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="auth/sign-in" />
      <Stack.Screen name="auth/sign-up" />
      <Stack.Screen name="auth/reset-password" />
      <Stack.Screen name="app" />
      <Stack.Screen name="legal/terms" />
      <Stack.Screen name="legal/privacy" />
      <Stack.Screen name="legal/safety" />
      <Stack.Screen name="legal/payments" />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <ThemeProvider>
      <StartupIntro>
        <AppShell />
      </StartupIntro>
    </ThemeProvider>
  );
}
