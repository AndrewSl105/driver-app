import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { validateIdentifier } from '../domain/identifier';
import { useAuth } from '../state/AuthContext';
import { Button, Card, panelStyle, ScreenHeader, Txt } from '../ui/components';
import { fonts, radius, size, space, useTheme } from '../ui/theme';

export default function LoginScreen() {
  const { login } = useAuth();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [focused, setFocused] = useState<'id' | 'pw' | null>(null);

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

  const input = (which: 'id' | 'pw') => [
    styles.input,
    {
      backgroundColor: colors.surface,
      color: colors.ink,
      borderColor: focused === which ? colors.brand : colors.line,
    },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: colors.headerBg }}>
      <ScreenHeader sub="Rukh · for drivers" title="Driver login" />
      <KeyboardAvoidingView style={panelStyle(colors.bg)} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space[8] }]}
          keyboardShouldPersistTaps="handled"
        >
          <Card>
            <Txt variant="caption" color={colors.inkMuted} style={styles.label}>
              Phone or email
            </Txt>
            <TextInput
              value={identifier}
              onChangeText={setIdentifier}
              onFocus={() => setFocused('id')}
              onBlur={() => setFocused(null)}
              placeholder="+49 151 … or name@company.com"
              placeholderTextColor={colors.inkMuted}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
              textContentType="username"
              keyboardType="email-address"
              returnKeyType="next"
              style={input('id')}
              accessibilityLabel="Phone number or email"
            />

            <Txt variant="caption" color={colors.inkMuted} style={styles.label}>
              Password
            </Txt>
            <TextInput
              value={password}
              onChangeText={setPassword}
              onFocus={() => setFocused('pw')}
              onBlur={() => setFocused(null)}
              placeholder="Password"
              placeholderTextColor={colors.inkMuted}
              secureTextEntry
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={submit}
              style={input('pw')}
              accessibilityLabel="Password"
            />

            <View style={styles.errorBox}>
              {error ? (
                <Txt color={colors.danger} accessibilityRole="alert">
                  {error}
                </Txt>
              ) : null}
            </View>

            <Button label="Log in" onPress={submit} loading={submitting} size="large" />
          </Card>

          <Txt variant="caption" color={colors.inkMuted} style={styles.hint}>
            Demo: driver@49x.test or +49 151 12345678 · password shuttle123
          </Txt>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: space[4], paddingTop: space[5], maxWidth: 520, width: '100%', alignSelf: 'center' },
  label: { fontFamily: fonts[700], marginBottom: space[2] - 2, marginTop: space[2] },
  input: {
    minHeight: size.tapMin,
    borderRadius: radius.md,
    borderWidth: 1.5,
    paddingHorizontal: space[4],
    fontFamily: fonts[500],
    fontSize: 18,
    marginBottom: space[2],
  },
  errorBox: { minHeight: 24, marginVertical: space[2] },
  hint: { textAlign: 'center', marginTop: space[4] },
});
