import { QueryClientProvider } from '@tanstack/react-query';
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
import { AssignmentsProvider, NoticeToasts } from '../entities/assignment';
import { AuthProvider, useAuth, useAuthFlow } from '../entities/session';
import { AuthPrompts, FaceIdModal, SessionExpiredPrompt } from '../features/auth';
import { ChangeAlert } from '../features/acknowledge-change';
import { OfflineShadeProvider } from '../widgets/screen-header';
import { queryClient } from '../shared/api/queryClient';
import { SheetHost } from '../shared/ui/SheetHost';
import { AppErrorBoundary } from '../shared/ui/states';
import { ThemeProvider, useTheme } from '../shared/ui/theme';
import { ThemeTransitionProvider } from '../shared/ui/ThemeTransition';
import { installPointerCaptureGuard } from '../shared/lib/webPointerCapture';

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
        {/* A render crash anywhere below, providers included: the crash screen, never a red box. */}
        <AppErrorBoundary systemFont={!fontsLoaded}>
          <ThemeProvider>
            {/* The header's theme reveal: snapshots everything below and draws over it, sheets included. */}
            <ThemeTransitionProvider>
              {/* Server state cache (TanStack Query). Client state stays in its own stores. */}
              <QueryClientProvider client={queryClient}>
                <AuthProvider>
                  <Navigator fontsReady={fontsLoaded || !!fontError} />
                  {/* Simulated Face ID prompt: above every sheet and both navigation trees. */}
                  <FaceIdModal />
                </AuthProvider>
              </QueryClientProvider>
            </ThemeTransitionProvider>
          </ThemeProvider>
        </AppErrorBoundary>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Navigator({ fontsReady }: { fontsReady: boolean }) {
  const { session } = useAuth();
  const { locked, sessionExpired, expireSession, confirmSession } = useAuthFlow();
  const { colors, ready: themeReady } = useTheme();
  const ready = fontsReady && themeReady && session !== undefined;
  // A locked session (simulated Face ID on) stays on the login route: the list never renders underneath.
  const signedIn = !!session && !locked;

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  if (!ready) return null;

  const stack = (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="login" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="index" />
        <Stack.Screen
          name="assignment/[id]"
          options={{
            headerShown: false, // the screen draws its own header (JobHeader)
            // Push: comes in from the right. Pop: leaves to the right while the list returns from the
            // left. On iOS this resolves to the native push/pop with its parallax.
            animation: 'slide_from_right',
            gestureEnabled: true, // iOS swipe-back
            // iOS: swipe back from anywhere, not just the edge. Already the default on iOS 26+. On iOS 18
            // and below react-native-screens drives this gesture with `simple_push`, so a swipe-back there
            // has no parallax (the Back button still runs the native pop).
            fullScreenGestureEnabled: true,
            // No animationDuration: in react-native-screens it is iOS-only and ignored for the default
            // push/pop; Android's slide_from_right uses fixed native tweens. Both platforms keep native timing.
          }}
        />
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

  if (!signedIn || !session) return chrome(<SheetHost>{stack}</SheetHost>);

  // Keyed by driver: switching accounts starts from that driver's own cached data and outbox.
  return chrome(
    // A 401 doesn't log out: the tree stays, sync pauses and a blocking sheet asks to sign in again.
    <AssignmentsProvider key={session.driver.id} driverId={session.driver.id} token={session.token} onUnauthorized={expireSession} onAuthorized={confirmSession} paused={sessionExpired}>
      <OfflineShadeProvider>
        <SheetHost>
          {stack}
          <ChangeAlert />
          <NoticeToasts />
          <AuthPrompts />
          <SessionExpiredPrompt />
        </SheetHost>
      </OfflineShadeProvider>
    </AssignmentsProvider>,
  );
}
