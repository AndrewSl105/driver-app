import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { validateIdentifier } from '../domain/identifier';
import { useAuth } from '../state/AuthContext';
import { Button } from '../ui/components';
import { colors, font, radius, space, tapTarget } from '../ui/theme';

export default function LoginScreen() {
  const { login } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    const problem = validateIdentifier(identifier) ?? (password ? null : 'Enter your password.');
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await login(identifier.trim(), password);
      // Navigation happens automatically: the protected stack switches when the session appears.
    } catch (e) {
      setError((e as Error).message);
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View>
          <Text style={styles.title}>Driver login</Text>
          <Text style={styles.subtitle}>Your shifts and live job status.</Text>
        </View>

        <View style={styles.form}>
          <Text style={styles.label}>Phone or email</Text>
          <TextInput
            value={identifier}
            onChangeText={setIdentifier}
            placeholder="+49 151 … or name@company.com"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username"
            textContentType="username"
            keyboardType="email-address"
            returnKeyType="next"
            style={styles.input}
            accessibilityLabel="Phone number or email"
          />

          <Text style={styles.label}>Password</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="Password"
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={submit}
            style={styles.input}
            accessibilityLabel="Password"
          />

          {error ? (
            <Text style={styles.error} accessibilityRole="alert">
              {error}
            </Text>
          ) : null}

          <Button label="Log in" onPress={submit} loading={submitting} size="large" style={{ marginTop: space.lg }} />
        </View>

        <Text style={styles.hint}>Demo: driver@49x.test or +49 151 12345678 · password shuttle123</Text>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: { flex: 1, padding: space.xl, justifyContent: 'space-between', maxWidth: 480, width: '100%', alignSelf: 'center' },
  title: { fontSize: font.hero, fontWeight: '800', color: colors.text, marginTop: space.xl },
  subtitle: { fontSize: font.body, color: colors.textMuted, marginTop: space.xs },
  form: { gap: space.xs },
  label: { fontSize: font.caption, fontWeight: '700', color: colors.textMuted, marginTop: space.md },
  input: {
    minHeight: tapTarget.min,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: space.lg,
    fontSize: font.body + 2,
    color: colors.text,
  },
  error: { color: colors.danger, fontSize: font.body, marginTop: space.sm },
  hint: { fontSize: font.caption, color: colors.textMuted, textAlign: 'center' },
});
