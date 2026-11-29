import { StateView, type StateViewProps } from './StateView';

/**
 * Nothing to show, and nothing is wrong ("No jobs scheduled"). Muted by default;
 * `variant="success"` is the good empty ("All of today’s jobs are done").
 */
export function EmptyState({ variant = 'neutral', ...props }: Omit<StateViewProps, 'tone' | 'alert'> & { variant?: 'neutral' | 'success' }) {
  return <StateView {...props} tone={variant === 'success' ? 'success' : 'neutral'} />;
}

/**
 * An error AND nothing to show in its place. Reserved for: offline with no saved schedule, too many
 * sign-in attempts, an open job that was taken away, and a render crash. Everything else keeps data visible.
 */
export function ErrorScreen({ tone = 'danger', ...props }: Omit<StateViewProps, 'alert'>) {
  return <StateView {...props} tone={tone} alert />;
}
