import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatPunctuality, scheduleStatus } from '../../domain/itinerary';
import { durationMinutes, endDayOffset, formatDate, formatDuration, parseWallClock } from '../../domain/schedule';
import { advanceBlockedReason, NEXT_ACTION_LABEL, nextStatus, STATUS_LABEL } from '../../domain/status';
import type { Assignment } from '../../domain/types';
import { useAssignment, useAssignments } from '../../state/AssignmentsContext';
import { useAuth } from '../../state/AuthContext';
import { BOARDING_SHEET_ID, BOARDING_SHEET_PRIORITY, BoardingSheet } from '../../ui/BoardingDialog';
import {
  Card,
  EmptyState,
  panelStyle,
  ScreenHeader,
  SectionLabel,
  StatusProgress,
  Tile,
  Tiles,
  Txt,
  useNow,
} from '../../ui/components';
import { completedFold } from '../../ui/handoverStore';
import { DiffHighlight } from '../../ui/DiffHighlight';
import { DispatchPanel } from '../../ui/DispatchPanel';
import { HoldToConfirm } from '../../ui/HoldToConfirm';
import { ItineraryTimeline } from '../../ui/ItineraryTimeline';
import { NavigateButton } from '../../ui/NavigateButton';
import { recentChanges } from '../../ui/recentChanges';
import { useSheet } from '../../ui/SheetHost';
import { SlideToConfirm } from '../../ui/SlideToConfirm';
import { fonts, space, useTheme } from '../../ui/theme';

const BLOCK_MESSAGE = {
  needs_ack: 'Confirm the dispatch change first',
  other_job_active: 'Finish your current job before starting this one',
} as const;

export default function AssignmentDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const assignment = useAssignment(id);
  const { assignments, hydrated, outbox, advanceStatus, checkInStop, sendReport } = useAssignments();
  const { session } = useAuth();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const sheet = useSheet();
  const now = useNow(15_000);

  // The job version the head-count sheet was opened for. A dispatcher change pre-empts that sheet
  // (its onDismiss clears this) and it does not come back by itself once the change is confirmed.
  const [boardingFor, setBoardingFor] = useState<number | null>(null);

  // Replay the diff once, the first time a just-acknowledged job is opened.
  const [replay] = useState(() => (assignment ? recentChanges.peek(assignment.id, assignment.version) : null));
  const replayKey = replay && assignment ? `${assignment.id}@${assignment.version}` : null;
  useEffect(() => {
    if (!replayKey) return;
    const [jobId, v] = replayKey.split('@');
    recentChanges.markPlayed(jobId, Number(v));
  }, [replayKey]);

  if (!assignment) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.headerBg }}>
        <ScreenHeader back title={hydrated ? 'Not found' : 'Loading…'} titleVariant="title" />
        <View style={panelStyle(colors.bg)}>
          <EmptyState
            title={hydrated ? 'Assignment not found' : 'Loading…'}
            body={hydrated ? 'It may have been removed or reassigned by dispatch.' : undefined}
          />
        </View>
      </View>
    );
  }

  const a = assignment;
  const next = nextStatus(a.status);
  const blocked = advanceBlockedReason(a, assignments);
  const blockedText = blocked === 'needs_ack' || blocked === 'other_job_active' ? BLOCK_MESSAGE[blocked] : null;
  const pending = outbox.filter((o) => o.assignmentId === a.id).length;
  const tripActive = a.status === 'in_progress';
  const dispatchPhone = session?.dispatch.phone;
  const startClock = parseWallClock(a.start.time);

  const openBoarding = () => {
    const openedFor = a.version;
    setBoardingFor(openedFor);
    sheet.open({
      id: BOARDING_SHEET_ID,
      priority: BOARDING_SHEET_PRIORITY,
      blocking: true,
      accessibilityLabel: 'How many passengers boarded',
      onDismiss: () => setBoardingFor(null),
      render: () => (
        <LiveBoardingSheet
          id={a.id}
          openedFor={openedFor}
          onClose={() => sheet.close(BOARDING_SHEET_ID)}
          onStart={(boarded) => advanceStatus(a.id, 'in_progress', { boarded })}
        />
      ),
    });
  };

  const sub = tripActive ? <TripSub a={a} now={now} /> : `${formatDate(startClock.date)} · ${a.bus.plate} · ${a.type}`;

  const statusCard = (
    <Card>
      <StatusProgress status={a.status} />
      {next && next !== 'completed' ? (
        <SlideToConfirm
          label={NEXT_ACTION_LABEL[a.status] ?? ''}
          confirmedLabel={next === 'in_progress' ? 'Count passengers' : STATUS_LABEL[next]}
          blockedReason={blockedText ?? (boardingFor !== null ? 'Counting passengers…' : null)}
          onConfirm={() => (next === 'in_progress' ? openBoarding() : advanceStatus(a.id, next))}
        />
      ) : null}
      {a.status === 'completed' ? (
        <Txt variant="bodyLg" color={colors.success}>
          ✓ Trip completed{a.boarded !== undefined ? ` · ${a.boarded} on board` : ''}
        </Txt>
      ) : null}
      {pending > 0 ? (
        <Txt variant="caption" color={colors.inkMuted} style={{ marginTop: space[3] }}>
          Saved on this phone · sending to dispatch…
        </Txt>
      ) : null}
    </Card>
  );

  const dispatch = (
    <>
      <SectionLabel>Tell dispatch</SectionLabel>
      <DispatchPanel assignment={a} outbox={outbox} dispatchPhone={dispatchPhone} now={now} onReport={(code) => sendReport(a.id, code)} />
    </>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.headerBg }}>
      <ScreenHeader back title={a.client} titleVariant="title" sub={sub} />
      <View style={panelStyle(colors.bg)}>
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 48 }]}>
          {statusCard}

          {replay ? (
            <>
              <SectionLabel>Just changed by dispatch</SectionLabel>
              <DiffHighlight changes={replay} />
            </>
          ) : null}

          {tripActive ? (
            <>
              <SectionLabel>Stops</SectionLabel>
              <Card style={{ paddingBottom: space[3] }}>
                <ItineraryTimeline assignment={a} onCheckIn={(i) => checkInStop(a.id, i)} />
              </Card>
              <Card style={{ marginTop: space[3] }}>
                <HoldToConfirm
                  title="Complete trip"
                  consequence="Hold to confirm. This can't be undone."
                  onConfirm={() => {
                    // The list shows it as a card for a moment, then folds it into "Completed".
                    completedFold.markCompleted(a.id);
                    advanceStatus(a.id, 'completed');
                  }}
                />
              </Card>
              {dispatch}
            </>
          ) : (
            <>
              <SectionLabel>Pickup → drop-off</SectionLabel>
              <Card style={{ gap: space[3] }}>
                <Place time={startClock.time} place={a.start.place} caption="Pickup" />
                <Place
                  time={parseWallClock(a.end.time).time}
                  plus={endDayOffset(a)}
                  place={a.end.place}
                  caption={`Drop-off · ${formatDuration(durationMinutes(a))}`}
                />
                {a.status !== 'completed' ? (
                  <NavigateButton place={a.start.place} location={a.start.location} label="Navigate to pickup" />
                ) : null}
              </Card>

              <View style={{ marginTop: space[3] }}>
                <Tiles>
                  <Tile
                    label={a.boarded !== undefined ? 'Boarded' : 'Passengers'}
                    value={a.boarded !== undefined ? `${a.boarded} / ${a.passengers}` : String(a.passengers)}
                  />
                  <Tile label="Bus" value={a.bus.plate} />
                  <Tile
                    label="Seats"
                    value={String(a.bus.seats)}
                    detail={a.passengers > a.bus.seats ? 'Too few: call dispatch' : undefined}
                    tone={colors.danger}
                  />
                  <Tile label="Type" value={a.type === 'shuttle' ? 'Shuttle' : 'Transfer'} />
                </Tiles>
              </View>

              {a.notes ? (
                <>
                  <SectionLabel>Notes from dispatch</SectionLabel>
                  <Card>
                    <Txt>{a.notes}</Txt>
                  </Card>
                </>
              ) : null}

              <SectionLabel>Itinerary</SectionLabel>
              <Card style={{ paddingBottom: space[3] }}>
                <ItineraryTimeline assignment={a} onCheckIn={(i) => checkInStop(a.id, i)} />
              </Card>

              {a.status !== 'completed' ? dispatch : null}
            </>
          )}
        </ScrollView>
      </View>
    </View>
  );
}

/**
 * The head-count sheet, reading the job live. advanceStatus re-checks the safety rules itself; the
 * version check also stops a count taken for an older version of the job from starting the trip.
 */
function LiveBoardingSheet({
  id,
  openedFor,
  onClose,
  onStart,
}: {
  id: string;
  openedFor: number;
  onClose: () => void;
  onStart: (boarded: number) => void;
}) {
  const job = useAssignment(id);
  if (!job) return null;
  return (
    <BoardingSheet
      expected={job.passengers}
      seats={job.bus.seats}
      onCancel={onClose}
      onConfirm={(boarded) => {
        onClose();
        if (job.version === openedFor) onStart(boarded);
      }}
    />
  );
}

/** "In progress · 41 on board · 2 min late", the late part in the signal colour. */
function TripSub({ a, now }: { a: Assignment; now: number }) {
  const { colors } = useTheme();
  const p = scheduleStatus(a, now);
  const onBoard = a.boarded ?? a.passengers;
  return (
    <Txt variant="caption" color={colors.onHeader} style={{ marginBottom: 2 }} numberOfLines={1}>
      In progress · {onBoard} on board
      {p ? (
        <Text style={{ color: p.kind === 'late' ? colors.warn : colors.onHeader, fontFamily: fonts[700] }}>
          {` · ${formatPunctuality(p)}`}
        </Text>
      ) : null}
    </Txt>
  );
}

function Place({ time, place, caption, plus = 0 }: { time: string; place: string; caption: string; plus?: number }) {
  const { colors } = useTheme();
  return (
    <View style={styles.place} accessible accessibilityLabel={`${caption}: ${time}${plus ? ' next day' : ''}, ${place}`}>
      <Text style={[styles.placeTime, { color: colors.ink }]}>
        {time}
        {plus > 0 ? <Text style={[styles.plus, { color: colors.accentSky }]}> +{plus}</Text> : null}
      </Text>
      <View style={{ flex: 1 }}>
        <Txt variant="bodyLg">{place}</Txt>
        <Txt variant="caption" color={colors.inkMuted}>
          {caption}
        </Txt>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: space[4], paddingTop: space[5], maxWidth: 640, width: '100%', alignSelf: 'center' },
  place: { flexDirection: 'row', gap: space[3], alignItems: 'flex-start' },
  placeTime: { width: 64, fontFamily: fonts[800], fontSize: 20, lineHeight: 24, fontVariant: ['tabular-nums'] },
  plus: { fontFamily: fonts[800], fontSize: 12 },
});
