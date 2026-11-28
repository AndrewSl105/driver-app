import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { durationMinutes, endDayOffset, formatDate, formatDuration, parseWallClock } from '../../domain/schedule';
import {
  advanceBlockedReason,
  hasUnacknowledgedChange,
  NEXT_ACTION_LABEL,
  nextStatus,
  STATUS_FLOW,
  STATUS_LABEL,
  statusIndex,
} from '../../domain/status';
import type { Assignment } from '../../domain/types';
import { useAssignment, useAssignments } from '../../state/AssignmentsContext';
import { pendingCountFor } from '../../state/assignmentsReducer';
import { useAuth } from '../../state/AuthContext';
import { BoardingDialog } from '../../ui/BoardingDialog';
import { Button, Card, ChangeBanner, DirectionsButton, EmptyState, InfoRow, OfflineBanner, SectionTitle, useNow } from '../../ui/components';
import { DispatchPanel } from '../../ui/DispatchPanel';
import { ItineraryTimeline } from '../../ui/ItineraryTimeline';
import { colors, font, space, statusColor } from '../../ui/theme';

const BLOCK_MESSAGE = {
  needs_ack: 'Confirm the dispatch change above before updating the status.',
  other_job_active: 'Finish your current job before starting this one.',
} as const;

export default function AssignmentDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const assignment = useAssignment(id);
  const { assignments, hydrated, outbox, offline, advanceStatus, acknowledge, checkInStop, sendReport } = useAssignments();
  const { session } = useAuth();
  const now = useNow(15_000);
  // The job version the head-count dialog was opened for. A dispatcher change bumps the version,
  // which closes the dialog for good: it must not pop back up by itself once the change is confirmed.
  const [boardingFor, setBoardingFor] = useState<number | null>(null);

  if (!assignment) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <EmptyState
          title={hydrated ? 'Assignment not found' : 'Loading…'}
          body={hydrated ? 'It may have been removed or reassigned by dispatch.' : undefined}
        />
      </SafeAreaView>
    );
  }

  const a = assignment;
  const next = nextStatus(a.status);
  const blocked = advanceBlockedReason(a, assignments);
  const pending = pendingCountFor(outbox, a.id);
  const dispatchPhone = session?.dispatch.phone;
  const tripActive = a.status === 'in_progress';

  const itinerary = (
    <>
      <SectionTitle>{tripActive ? 'Stops · check in as you go' : 'Itinerary'}</SectionTitle>
      <Card>
        <ItineraryTimeline assignment={a} now={now} onCheckIn={(i) => checkInStop(a.id, i)} />
      </Card>
    </>
  );

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <Stack.Screen options={{ title: a.client }} />
      <ScrollView contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="automatic">
        {offline ? <OfflineBanner pending={outbox.length} /> : null}
        {hasUnacknowledgedChange(a) ? <ChangeBanner changes={a.changes} onAcknowledge={() => acknowledge(a.id)} /> : null}

        {/* Status: the one thing a driver does on this screen, so it comes first. */}
        <SectionTitle>Status</SectionTitle>
        <Card>
          <StatusSteps assignment={a} />
          {next && blocked === null ? (
            <Button
              label={NEXT_ACTION_LABEL[a.status] ?? ''}
              size="large"
              // Starting the trip asks for the head count first; every other step is one tap.
              onPress={() => (next === 'in_progress' ? setBoardingFor(a.version) : advanceStatus(a.id, next))}
              accessibilityHint={`Sets status to ${STATUS_LABEL[next]}`}
              style={{ marginTop: space.lg }}
            />
          ) : null}
          {blocked === 'needs_ack' || blocked === 'other_job_active' ? (
            <Text style={styles.blocked}>{BLOCK_MESSAGE[blocked]}</Text>
          ) : null}
          {pending > 0 ? <Text style={styles.pending}>Saved on this phone · sending to dispatch…</Text> : null}
        </Card>

        {tripActive ? itinerary : null}

        <SectionTitle>{formatDate(parseWallClock(a.start.time).date)}</SectionTitle>
        <Card>
          <InfoRow label="Pickup" value={parseWallClock(a.start.time).time} detail={a.start.place} />
          {a.status !== 'in_progress' && a.status !== 'completed' ? (
            <DirectionsButton place={a.start.place} location={a.start.location} />
          ) : null}
          <InfoRow
            label="Drop-off"
            value={`${parseWallClock(a.end.time).time}${endDayOffset(a) > 0 ? `  (next day)` : ''}`}
            detail={a.end.place}
          />
          {a.status === 'in_progress' ? <DirectionsButton place={a.end.place} location={a.end.location} /> : null}
          <InfoRow label="Duration" value={formatDuration(durationMinutes(a))} />
        </Card>

        <SectionTitle>Job</SectionTitle>
        <Card style={styles.grid}>
          <View style={styles.gridItem}>
            <InfoRow label="Bus plate" value={a.bus.plate} detail={`${a.bus.seats} seats`} />
          </View>
          <View style={styles.gridItem}>
            <InfoRow
              label={a.boarded !== undefined ? 'Boarded' : 'Passengers'}
              value={a.boarded !== undefined ? `${a.boarded} of ${a.passengers}` : String(a.passengers)}
              detail={a.boarded !== undefined && a.boarded < a.passengers ? `${a.passengers - a.boarded} missing` : undefined}
            />
          </View>
          <View style={styles.gridItem}>
            <InfoRow label="Client" value={a.client} />
          </View>
          <View style={styles.gridItem}>
            <InfoRow label="Type" value={a.type === 'shuttle' ? 'Employee shuttle' : 'Group transfer'} />
          </View>
        </Card>
        {a.passengers > a.bus.seats ? (
          <Text style={styles.warning}>More passengers than seats. Call dispatch.</Text>
        ) : null}

        {a.notes ? (
          <>
            <SectionTitle>Notes from dispatch</SectionTitle>
            <Card>
              <Text style={styles.notes}>{a.notes}</Text>
            </Card>
          </>
        ) : null}

        {tripActive ? null : itinerary}

        <SectionTitle>Dispatch</SectionTitle>
        <Card>
          <DispatchPanel
            assignment={a}
            outbox={outbox}
            dispatchPhone={dispatchPhone}
            now={now}
            onReport={(code) => sendReport(a.id, code)}
          />
        </Card>
      </ScrollView>
      {boardingFor === a.version && blocked === null && a.status === 'arrived_at_pickup' ? (
        <BoardingDialog
          expected={a.passengers}
          seats={a.bus.seats}
          onCancel={() => setBoardingFor(null)}
          onConfirm={(boarded) => {
            setBoardingFor(null);
            advanceStatus(a.id, 'in_progress', { boarded });
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}

function StatusSteps({ assignment: a }: { assignment: Assignment }) {
  const current = statusIndex(a.status);
  return (
    <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: STATUS_FLOW.length - 1, now: current }}>
      {STATUS_FLOW.map((s, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <View key={s} style={styles.step}>
            <View
              style={[
                styles.dot,
                (done || active) && { backgroundColor: statusColor[a.status], borderColor: statusColor[a.status] },
              ]}
            >
              {done ? <Text style={styles.check}>✓</Text> : null}
            </View>
            <Text style={[styles.stepLabel, active && styles.stepActive, done && styles.stepDone]}>{STATUS_LABEL[s]}</Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.lg, paddingBottom: 48, maxWidth: 640, width: '100%', alignSelf: 'center' },
  blocked: { marginTop: space.lg, fontSize: font.body, fontWeight: '600', color: colors.text },
  pending: { marginTop: space.md, fontSize: font.caption, color: colors.textMuted },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  gridItem: { width: '50%' },
  warning: { marginTop: space.sm, color: colors.danger, fontWeight: '700' },
  notes: { fontSize: font.body, color: colors.text, lineHeight: 22 },
  step: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 6 },
  dot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  check: { color: '#FFF', fontSize: 13, fontWeight: '800' },
  stepLabel: { fontSize: font.body, color: colors.textMuted },
  stepActive: { color: colors.text, fontWeight: '800', fontSize: font.body + 2 },
  stepDone: { color: colors.text },
});
