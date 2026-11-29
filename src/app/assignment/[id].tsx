import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { userMessage } from '../../data/errors';
import { formatSyncTime } from '../../domain/connection';
import { durationMinutes, endDayOffset, formatDuration, parseWallClock } from '../../domain/schedule';
import { actionCopy, emptyCopy, jobPhrase } from '../../domain/stateCopy';
import { advanceBlockedReason, NEXT_ACTION_LABEL, nextStatus, STATUS_LABEL } from '../../domain/status';
import type { ReportCode } from '../../domain/types';
import { useAssignment, useAssignments } from '../../state/AssignmentsContext';
import { useAuth } from '../../state/AuthContext';
import { BOARDING_SHEET_ID, BOARDING_SHEET_PRIORITY, BoardingSheet } from '../../ui/BoardingDialog';
import { dialDispatch } from '../../ui/CallRow';
import {
  Card,
  panelStyle,
  SectionLabel,
  StatusProgress,
  Txt,
  useNow,
} from '../../ui/components';
import { completedFold } from '../../ui/handoverStore';
import { DiffHighlight } from '../../ui/DiffHighlight';
import { DispatchPanel } from '../../ui/DispatchPanel';
import { NowCard } from '../../ui/NowCard';
import { StopsList } from '../../ui/StopsList';
import { haptics } from '../../ui/haptics';
import { JOB_PANEL_OVERLAP, JobHeader } from '../../ui/JobHeader';
import { ItineraryTimeline } from '../../ui/ItineraryTimeline';
import { VOICE_BAR_ESTIMATE, VoiceBar } from '../../ui/VoiceBar';
import { VOICE_SHEET_ID, VoiceSheet, type VoiceActions } from '../../ui/VoiceSheet';
import { voiceAvailable } from '../../voice/voicePlan';
import { NavigateButton } from '../../ui/NavigateButton';
import { recentChanges } from '../../ui/recentChanges';
import { useSheet } from '../../ui/SheetHost';
import { SlideToConfirm } from '../../ui/SlideToConfirm';
import { VehicleCard } from '../../ui/VehicleCard';
import { ErrorScreen, RouteErrorBoundary, SectionEmpty, SkeletonList } from '../../ui/states';
import { fonts, space, useTheme } from '../../ui/theme';

export { RouteErrorBoundary as ErrorBoundary };

const BLOCK_MESSAGE = {
  needs_ack: 'Confirm the dispatch change first',
  other_job_active: 'Finish your current job before starting this one',
} as const;

export default function AssignmentDetailsScreen() {
  const { id, voice } = useLocalSearchParams<{ id: string; voice?: string }>();
  const router = useRouter();
  const assignment = useAssignment(id);
  const { assignments, hydrated, outbox, removed, advanceStatus, checkInStop, undoCheckIn, sendReport, cancelReport } = useAssignments();
  const focused = useIsFocused();
  // Completed from this screen: keep the trip layout with the success state instead of switching away.
  const [completedHere, setCompletedHere] = useState(false);
  const [flash, setFlash] = useState<{ index: number; key: number } | null>(null);
  /** The voice bar's measured height (it includes the bottom safe area); null until laid out. */
  const [voiceBarH, setVoiceBarH] = useState<number | null>(null);

  // Starting the trip happens AT the pickup, so the pickup counts as checked in. Done once, only
  // for a trip started from this screen (stamping an older trip with "now" would invent a delay),
  // and in an effect: checkInStop reads the provider's state, which sees in_progress only after commit.
  const startedHere = useRef(false);
  const tripStatus = assignment?.status;
  const pickupPassed = !!assignment?.itinerary[0]?.passedAt;
  const assignmentId = assignment?.id;
  useEffect(() => {
    if (!startedHere.current || tripStatus !== 'in_progress' || !assignmentId) return;
    startedHere.current = false;
    if (!pickupPassed) checkInStop(assignmentId, 0);
  }, [tripStatus, pickupPassed, assignmentId, checkInStop]);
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

  // ---- the trip actions, shared by the buttons and by voice (no second code path)
  const completeTrip = useCallback(() => {
    if (!assignmentId) return;
    // The list shows it as the hero for a moment, then folds it into "Completed".
    completedFold.markCompleted(assignmentId);
    advanceStatus(assignmentId, 'completed');
    setCompletedHere(true);
  }, [assignmentId, advanceStatus]);
  const checkIn = useCallback(
    (i: number) => {
      if (assignmentId) checkInStop(assignmentId, i);
    },
    [assignmentId, checkInStop],
  );
  const undoStop = useCallback(
    (i: number) => {
      if (assignmentId) undoCheckIn(assignmentId, i);
    },
    [assignmentId, undoCheckIn],
  );

  // ---- voice: a shortcut on this screen while the trip is under way, never the only way
  const voiceOpen = useRef(false);
  const reopenVoice = useRef<(blocking: boolean) => void>(() => {});
  const openVoice = useCallback(
    (blocking = false) => {
      if (!assignmentId) return;
      const actions: VoiceActions = {
        checkIn: (i) => {
          checkIn(i);
          setFlash({ index: i, key: Date.now() });
        },
        undoCheckIn: undoStop,
        sendReport: (code: ReportCode) => sendReport(assignmentId, code),
        cancelReport: (reportId) => cancelReport(assignmentId, reportId),
        // Same as the breakdown slider: two warning buzzes, then the report.
        reportBreakdown: () => {
          haptics.breakdownReported();
          sendReport(assignmentId, 'breakdown');
        },
        completeTrip,
      };
      voiceOpen.current = true;
      sheet.open({
        id: VOICE_SHEET_ID,
        blocking,
        accessibilityLabel: 'Voice command',
        onDismiss: () => {
          voiceOpen.current = false;
        },
        render: () => (
          <VoiceSheet
            assignmentId={assignmentId}
            dispatchPhone={session?.dispatch.phone}
            actions={actions}
            // Re-opening the same id only swaps the spec: the sheet keeps its state.
            onBlockingChange={(b) => {
              if (voiceOpen.current) reopenVoice.current(b);
            }}
            onClose={() => sheet.close(VOICE_SHEET_ID)}
          />
        ),
      });
    },
    [assignmentId, checkIn, undoStop, sendReport, cancelReport, completeTrip, sheet, session?.dispatch.phone],
  );
  useEffect(() => {
    reopenVoice.current = openVoice;
  }, [openVoice]);
  const canVoice = !!assignment && voiceAvailable(assignment);

  // Leaving the screen closes the mic.
  useEffect(() => {
    if (!focused && voiceOpen.current) sheet.close(VOICE_SHEET_ID);
  }, [focused, sheet]);

  // Debug "Voice demo phrases" open this screen with ?voice=1 and a queued phrase.
  useEffect(() => {
    if (voice !== '1' || !canVoice || !focused) return;
    router.setParams({ voice: undefined });
    openVoice();
  }, [voice, canVoice, focused, openVoice, router]);

  const voiceA11y = canVoice
    ? {
        accessibilityActions: [{ name: 'voice', label: 'Voice command' }],
        onAccessibilityAction: (e: { nativeEvent: { actionName: string } }) => {
          if (e.nativeEvent.actionName === 'voice') openVoice();
        },
      }
    : {};
  const dock = canVoice ? <VoiceBar onPress={() => openVoice()} onHeight={setVoiceBarH} /> : null;
  // With the bar: exactly its measured height + 16, so nothing ever sits under it.
  const barSpace = (voiceBarH ?? VOICE_BAR_ESTIMATE + insets.bottom) + space[4];

  if (!assignment) {
    // Reassigned or removed by dispatch (a 404 on an update, or gone from the latest list): say what
    // changed and take the driver back. Its queued updates were dropped and logged by the provider.
    const gone = id ? removed[id] : undefined;
    const m = userMessage('not_found', gone ? { what: jobPhrase(gone), at: formatSyncTime(gone.at) } : {});
    const phone = session?.dispatch.phone;
    const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
    return (
      <View style={{ flex: 1, backgroundColor: colors.headerBg }}>
        <JobHeader title={gone?.client ?? 'Job'} />
        <View style={[panelStyle(colors.bg), styles.panel]}>
          {hydrated ? (
            <ScrollView contentContainerStyle={[styles.content, { flexGrow: 1, paddingBottom: insets.bottom + space[6] }]}>
              <ErrorScreen
                icon="swap-document"
                tone="warn"
                title={m.title}
                body={m.body}
                primary={{ label: actionCopy.backToList, onPress: back }}
                secondary={phone ? { label: actionCopy.callDispatch, onPress: () => dialDispatch(phone) } : undefined}
              />
            </ScrollView>
          ) : (
            <View style={styles.content}>
              <SkeletonList count={2} />
            </View>
          )}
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
          onStart={(boarded) => {
            startedHere.current = true;
            advanceStatus(a.id, 'in_progress', { boarded });
          }}
        />
      ),
    });
  };

  // The trip layout: in progress, or completed a moment ago from this screen.
  const tripView = tripActive || (completedHere && a.status === 'completed');
  if (tripView) {
    const passedCount = a.itinerary.filter((st) => st.passedAt).length;
    return (
      <View style={{ flex: 1, backgroundColor: colors.headerBg }} {...voiceA11y}>
        <JobHeader title={a.client} />
        <View style={[panelStyle(colors.bg), styles.panel]}>
          {/* Bottom space: the voice bar's height + 16 (or room for the report popup without it). */}
          <ScrollView contentContainerStyle={[styles.content, { paddingBottom: canVoice ? barSpace : insets.bottom + 112 }]}>
            {replay ? <DiffHighlight changes={replay} /> : null}

            <ZoneLabel left="Now" />
            <NowCard
              assignment={a}
              now={now}
              completed={a.status === 'completed'}
              onCheckIn={checkIn}
              onUndoCheckIn={undoStop}
              onPassed={(i) => setFlash({ index: i, key: Date.now() })}
              onComplete={completeTrip}
            />

            {/* The itinerary always holds pickup and drop-off; with nothing between them it's a direct transfer. */}
            {a.itinerary.length <= 2 ? (
              <>
                <ZoneLabel left="Stops" />
                <SectionEmpty icon="route" title={emptyCopy.directTransfer.title} text={emptyCopy.directTransfer.body} />
              </>
            ) : (
              <>
                <ZoneLabel left="Stops" right={`${passedCount} of ${a.itinerary.length} done`} />
                <StopsList assignment={a} flash={flash} />
              </>
            )}

            <ZoneLabel left="Need help?" right="Dispatch sees it instantly" />
            <DispatchPanel
              assignment={a}
              dispatchPhone={dispatchPhone}
              now={now}
              animate={focused}
              disabled={a.status === 'completed'}
            />
          </ScrollView>
          {dock}
        </View>
      </View>
    );
  }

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
      <ZoneLabel left="Need help?" right="Dispatch sees it instantly" />
      <DispatchPanel assignment={a} dispatchPhone={dispatchPhone} now={now} animate={focused} />
    </>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.headerBg }} {...voiceA11y}>
      <JobHeader title={a.client} />
      <View style={[panelStyle(colors.bg), styles.panel]}>
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: canVoice ? barSpace : insets.bottom + 48 }]}>
          {statusCard}

          {replay ? (
            <>
              <SectionLabel>Just changed by dispatch</SectionLabel>
              <DiffHighlight changes={replay} />
            </>
          ) : null}

          {(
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

              <SectionLabel>Vehicle</SectionLabel>
              <VehicleCard assignment={a} />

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
                <ItineraryTimeline assignment={a} onCheckIn={checkIn} />
              </Card>

              {a.status !== 'completed' ? dispatch : null}
            </>
          )}
        </ScrollView>
        {dock}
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

/** Zone label: 13/800 caps muted, 20 above and 8 below, with an optional note on the right. */
function ZoneLabel({ left, right }: { left: string; right?: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.zone}>
      <Text style={[styles.zoneLeft, { color: colors.inkMuted }]} accessibilityRole="header">
        {left}
      </Text>
      {right ? <Text style={[styles.zoneRight, { color: colors.inkMuted }]}>{right}</Text> : null}
    </View>
  );
}

function Place({ time, place, caption, plus = 0 }: { time: string; place: string; caption: string; plus?: number }) {
  const { colors } = useTheme();
  return (
    <View style={styles.place} accessible accessibilityLabel={`${caption}: ${time}${plus ? ' next day' : ''}, ${place}`}>
      {/* "+1" on its own line: inline it pushed "HH:mm" past the column and wrapped it. */}
      <View style={styles.placeTimeCol}>
        <Text style={[styles.placeTime, { color: colors.ink }]} numberOfLines={1} maxFontSizeMultiplier={TIME_MAX_SCALE} adjustsFontSizeToFit minimumFontScale={0.7}>
          {time}
        </Text>
        {plus > 0 ? (
          <Text style={[styles.plus, { color: colors.accentSky }]} numberOfLines={1} maxFontSizeMultiplier={TIME_MAX_SCALE}>
            +{plus} day
          </Text>
        ) : null}
      </View>
      <View style={{ flex: 1 }}>
        <Txt variant="bodyLg">{place}</Txt>
        <Txt variant="caption" color={colors.inkMuted}>
          {caption}
        </Txt>
      </View>
    </View>
  );
}

/** "HH:mm" at 20/800 is about 61 px; the 72 px column holds it to ~1.15x, adjustsFontSizeToFit backs it up. */
const TIME_MAX_SCALE = 1.15;

const styles = StyleSheet.create({
  panel: { marginTop: -JOB_PANEL_OVERLAP },
  content: { padding: space[4], paddingTop: space[5], maxWidth: 640, width: '100%', alignSelf: 'center' },
  place: { flexDirection: 'row', gap: space[3], alignItems: 'flex-start' },
  placeTimeCol: { width: 72, flexShrink: 0 },
  placeTime: { fontFamily: fonts[800], fontSize: 20, lineHeight: 24, fontVariant: ['tabular-nums'] },
  plus: { fontFamily: fonts[800], fontSize: 12, lineHeight: 16 },
  zone: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 20, marginBottom: 8, marginHorizontal: space[1] },
  zoneLeft: { fontFamily: fonts[800], fontSize: 13, letterSpacing: 0.8, textTransform: 'uppercase' },
  zoneRight: { fontFamily: fonts[600], fontSize: 13 },
});
