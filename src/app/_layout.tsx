import {
  Onest_400Regular,
  Onest_500Medium,
  Onest_600SemiBold,
  Onest_700Bold,
  Onest_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/onest';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, type ReactNode } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AssignmentsProvider } from '../state/AssignmentsContext';
import { AuthProvider, useAuth } from '../state/AuthContext';
import { ChangeAlert } from '../ui/ChangeAlert';
import { NoticeToasts } from '../ui/NoticeToasts';
import { OfflineShadeProvider } from '../ui/OfflineShade';
import { SheetHost } from '../ui/SheetHost';
import { ThemeProvider, useTheme } from '../ui/theme';
import { installPointerCaptureGuard } from '../ui/webPointerCapture';

installPointerCaptureGuard();

// Keep the splash up until the fonts, the stored theme and the stored session are read,
// so a Night user never sees a Day frame and nothing renders in a fallback font.
SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Onest_400Regular,
    Onest_500Medium,
    Onest_600SemiBold,
    Onest_700Bold,
    Onest_800ExtraBold,
  });

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <AuthProvider>
            <Navigator fontsReady={fontsLoaded || !!fontError} />
          </AuthProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Navigator({ fontsReady }: { fontsReady: boolean }) {
  const { session, logout } = useAuth();
  const { colors, ready: themeReady } = useTheme();
  const ready = fontsReady && themeReady && session !== undefined;

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  if (!ready) return null;

  const stack = (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
      <Stack.Protected guard={!session}>
        <Stack.Screen name="login" />
      </Stack.Protected>
      <Stack.Protected guard={!!session}>
        <Stack.Screen name="index" />
        <Stack.Screen name="assignment/[id]" />
      </Stack.Protected>
    </Stack>
  );

  // Both headers are dark in both themes (brand by day, black at night): light status bar text.
  const chrome = (children: ReactNode) => (
    <>
      <StatusBar style="light" />
      {children}
    </>
  );

  if (!session) return chrome(<SheetHost>{stack}</SheetHost>);

  // Keyed by driver: switching accounts starts from that driver's own cached data and outbox.
  return chrome(
    <AssignmentsProvider key={session.driver.id} session={session} onUnauthorized={logout}>
      <OfflineShadeProvider>
        <SheetHost>
          {stack}
          <ChangeAlert />
          <NoticeToasts />
        </SheetHost>
      </OfflineShadeProvider>
    </AssignmentsProvider>,
  );
}
