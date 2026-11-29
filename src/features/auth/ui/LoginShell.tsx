import { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BusMark } from '../../../shared/ui/icons/BusMark';
import { fonts, PANEL_OVERLAP, radius, space, useTheme } from '../../../shared/ui/theme';

export function greeting(d = new Date()): string {
  const h = d.getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

/**
 * The mark, a big greeting and one line under it. No fixed height: it hugs its content on an 8 px
 * rhythm (safe area + 8 · logo row 40 · 32 · title 38 · 8 · subtitle 22 · 32 visible + panel overlap).
 */
function LoginHeader({ title, sub, compact }: { title: string; sub: string; compact?: boolean }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { backgroundColor: colors.headerBg, paddingTop: insets.top + space[2] }]}>
      <View style={styles.markRow} accessible accessibilityLabel="Rukh for drivers">
        <View style={styles.markTile}>
          <BusMark size={30} />
        </View>
        <Text style={[styles.markText, { color: colors.onHeader }]}>Rukh · for drivers</Text>
      </View>
      <Text style={[styles.greeting, compact && styles.greetingCompact, { color: colors.onHeader }]} accessibilityRole="header">
        {title}
      </Text>
      {compact ? null : <Text style={[styles.headerSub, { color: colors.onHeader }]}>{sub}</Text>}
    </View>
  );
}

/**
 * Header + rounded panel. The form scrolls; the actions are a fixed block under it, so the
 * KeyboardAvoidingView lifts them straight above the keyboard and they sit in the thumb zone.
 */
export function LoginShell({ title, sub, children, actions }: { title: string; sub: string; children: ReactNode; actions: ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboard(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboard(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return (
    <View style={{ flex: 1, backgroundColor: colors.headerBg }}>
      <LoginHeader title={title} sub={sub} compact={keyboard} />
      <KeyboardAvoidingView style={[styles.panel, { backgroundColor: colors.bg }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" bounces={false}>
          {children}
        </ScrollView>
        <View style={[styles.actions, { paddingBottom: keyboard ? space[3] : insets.bottom + space[4] }]}>{actions}</View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  // 8 px rhythm; paddingBottom is 32 visible + the panel overlap (62).
  header: { paddingHorizontal: space[6], paddingBottom: space[8] + PANEL_OVERLAP },
  markRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], opacity: 0.92 },
  markTile: { width: 40, height: 40, borderRadius: 12, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center' },
  markText: { fontFamily: fonts[700], fontSize: 15 },
  greeting: { fontFamily: fonts[800], fontSize: 34, lineHeight: 38, letterSpacing: -0.8, marginTop: space[8], marginBottom: space[2] },
  greetingCompact: { fontSize: 26, lineHeight: 30, marginTop: space[4], marginBottom: 0 },
  headerSub: { fontFamily: fonts[500], fontSize: 16, lineHeight: 22, opacity: 0.8 },
  panel: {
    flex: 1,
    marginTop: -PANEL_OVERLAP,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    overflow: 'hidden',
  },
  scroll: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: space[4], paddingTop: 22, paddingBottom: space[4], maxWidth: 520, width: '100%', alignSelf: 'center' },
  actions: { paddingHorizontal: space[4], paddingTop: space[2], maxWidth: 520, width: '100%', alignSelf: 'center' },
});
