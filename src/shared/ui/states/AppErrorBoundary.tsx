import { router, type ErrorBoundaryProps } from 'expo-router';
import { Component, Fragment, useEffect, useState, type ErrorInfo, type ReactNode } from 'react';
import { View } from 'react-native';
import { errorCode, userMessage } from '../../api/errors';
import { actionCopy } from '../../lib/copy';
import { useThemeOptional } from '../theme';
import { ErrorScreen } from './EmptyState';
import { t } from '../../i18n';

/**
 * A render crash never shows a red screen or a stack trace. The driver sees what happened, that their
 * work is safe (the schedule and the outbox are on disk), a way out, and a short code for support.
 * The full error goes to console.error.
 *
 * Two layers:
 *  - AppErrorBoundary (class) wraps the whole root layout, providers included;
 *  - every route exports `ErrorBoundary = RouteErrorBoundary` (Expo Router), so a crash in one screen
 *    keeps the providers and the navigator alive.
 * expo-updates is not a dependency, so "Reload the app" remounts the tree instead of reloadAsync().
 */

function logCrash(code: string, error: unknown, componentStack?: string | null) {
  console.error(`[crash] ${code}`, error, componentStack ?? '');
}

const goToList = () => {
  try {
    router.replace('/');
  } catch {
    // No navigator mounted (the crash was above it): the remount lands on the list anyway.
  }
};

export function CrashScreen({
  code,
  onReload,
  onBack,
  systemFont,
}: {
  code: string;
  onReload: () => void;
  onBack: () => void;
  systemFont?: boolean;
}) {
  const { colors } = useThemeOptional();
  const m = userMessage('unknown');
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ErrorScreen
        icon="warning"
        tone="danger"
        title={m.title}
        body={m.body}
        primary={{ label: actionCopy.reload, onPress: onReload }}
        secondary={{ label: actionCopy.backToList, onPress: onBack }}
        code={t('errors.codeLabel', { code })}
        systemFont={systemFont}
        safeArea
      />
    </View>
  );
}

interface BoundaryState {
  error: unknown;
  code: string | null;
  /** Bumped by "Reload the app": a new key remounts everything below. */
  generation: number;
}

export class AppErrorBoundary extends Component<{ children: ReactNode; systemFont?: boolean }, BoundaryState> {
  state: BoundaryState = { error: null, code: null, generation: 0 };

  static getDerivedStateFromError(error: unknown): Partial<BoundaryState> {
    return { error, code: errorCode(error instanceof Error ? error.message : String(error), new Date()) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    logCrash(this.state.code ?? '?', error, info.componentStack);
  }

  private reload = () => this.setState((s) => ({ error: null, code: null, generation: s.generation + 1 }));

  private back = () => {
    this.reload();
    setTimeout(goToList, 0);
  };

  render() {
    if (this.state.error) {
      return <CrashScreen code={this.state.code ?? ''} onReload={this.reload} onBack={this.back} systemFont={this.props.systemFont} />;
    }
    return <Fragment key={this.state.generation}>{this.props.children}</Fragment>;
  }
}

/** Expo Router's per-screen boundary: `export { RouteErrorBoundary as ErrorBoundary }` from a route file. */
export function RouteErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const [code] = useState(() => errorCode(error?.message ?? String(error), new Date()));
  useEffect(() => logCrash(code, error), [code, error]);
  return (
    <CrashScreen
      code={code}
      onReload={() => {
        retry();
      }}
      onBack={() => {
        goToList();
        retry();
      }}
    />
  );
}
