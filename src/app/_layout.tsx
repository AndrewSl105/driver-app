import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AssignmentsProvider } from '../state/AssignmentsContext';
import { AuthProvider, useAuth } from '../state/AuthContext';
import { ChangeAlert } from '../ui/ChangeAlert';
import { colors } from '../ui/theme';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <StatusBar style="dark" />
        <Navigator />
      </AuthProvider>
    </SafeAreaProvider>
  );
}

function Navigator() {
  const { session, logout } = useAuth();

  if (session === undefined) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
        <ActivityIndicator />
      </View>
    );
  }

  const stack = (
    <Stack
      screenOptions={{
        headerTransparent: false,
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.text,
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Protected guard={!session}>
        <Stack.Screen name="login" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={!!session}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="assignment/[id]" options={{ title: 'Assignment', headerBackTitle: 'Back' }} />
      </Stack.Protected>
    </Stack>
  );

  if (!session) return stack;

  // Keyed by driver: switching accounts starts from that driver's own cached data and outbox.
  return (
    <AssignmentsProvider key={session.driver.id} session={session} onUnauthorized={logout}>
      <View style={{ flex: 1 }}>
        {stack}
        <ChangeAlert />
      </View>
    </AssignmentsProvider>
  );
}
