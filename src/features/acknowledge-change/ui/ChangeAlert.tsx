import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { hasUnacknowledgedChange, parseWallClock, toEpoch } from '../../../entities/assignment/core';
import { DiffHighlight, useAssignment, useAssignmentActions, useAssignments } from '../../../entities/assignment';
import { Button, Txt } from '../../../shared/ui/components';
import { haptics } from '../../../shared/lib/haptics';
import { recentChanges } from '../model/recentChanges';
import { useSheet } from '../../../shared/ui/SheetHost';
import { fonts, motion, radius, space, useTheme } from '../../../shared/ui/theme';

/** Above every other sheet: a dispatcher change pre-empts the head count. */
export const CHANGE_SHEET_PRIORITY = 100;
const SHEET_ID = 'dispatcher-change';

/**
 * Watches for dispatcher changes and raises a blocking sheet for the earliest unacknowledged open job.
 * Driven by the merged (server + outbox) list: a queued acknowledgement keeps it closed, across a
 * restart too, because the queued ack is on disk. Buzzes once per `id@version`.
 */
export function ChangeAlert() {
  const { assignments } = useAssignments();
  const sheet = useSheet();

  const job = useMemo(
    () =>
      assignments
        .filter((a) => a.status !== 'completed' && hasUnacknowledgedChange(a))
        .sort((a, b) => toEpoch(a.start.time) - toEpoch(b.start.time))[0],
    [assignments],
  );
  const key = job ? `${job.id}@${job.version}` : null;
  const jobId = job?.id;

  const lastBuzz = useRef<string | null>(null);
  useEffect(() => {
    if (!key || !jobId) {
      sheet.close(SHEET_ID);
      return;
    }
    if (key !== lastBuzz.current) {
      lastBuzz.current = key;
      haptics.dispatcherChange();
    }
    sheet.open({
      id: SHEET_ID,
      priority: CHANGE_SHEET_PRIORITY,
      blocking: true,
      accessibilityLabel: 'Dispatch changed your job',
      render: () => <ChangeSheet key={key} jobId={jobId} onDone={() => sheet.close(SHEET_ID)} />,
    });
  }, [key, jobId, sheet]);

  return null;
}

function ChangeSheet({ jobId, onDone }: { jobId: string; onDone: () => void }) {
  const { colors } = useTheme();
  const { assignments } = useAssignments();
  const { acknowledge } = useAssignmentActions();
  const job = useAssignment(jobId);
  const router = useRouter();
  // Snapshot: after "Got it" the live job has no changes left, and the sheet is still sliding out.
  // (The sheet is remounted for every job version, so this is always the right diff.)
  const [changes] = useState(() => job?.changes ?? []);
  const more = assignments.filter((a) => a.status !== 'completed' && hasUnacknowledgedChange(a)).length;
  if (!job) return null;

  const confirm = (open: boolean) => {
    haptics.acknowledged();
    recentChanges.remember(job.id, job.version, changes);
    acknowledge(job.id);
    onDone();
    if (open) router.push(`/assignment/${job.id}`);
  };

  return (
    <View>
      <View style={[styles.stripe, { backgroundColor: colors.warn }]}>
        <Text style={[styles.stripeText, { color: colors.onWarn }]}>⚠ DISPATCH CHANGED YOUR JOB</Text>
      </View>
      <Txt variant="title">
        {parseWallClock(job.start.time).time} · {job.client}
      </Txt>
      <Txt color={colors.inkMuted} style={{ marginTop: space[1], marginBottom: space[4] }}>
        {more > 1 ? `1 of ${more} changed jobs. ` : ''}Confirm you&apos;ve seen this before you continue.
      </Txt>
      {changes.length ? (
        <DiffHighlight changes={changes} startDelay={motion.sheet} />
      ) : (
        <Txt color={colors.inkMuted}>Details were updated. Check the job.</Txt>
      )}
      <View style={{ gap: space[2] + 2, marginTop: space[5] }}>
        <Button label="Got it" size="large" onPress={() => confirm(false)} accessibilityHint="Confirms you have seen the change" />
        <Button label="Got it · open job" variant="secondary" onPress={() => confirm(true)} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stripe: {
    alignSelf: 'flex-start',
    height: 28,
    borderRadius: radius.pill,
    paddingHorizontal: space[3],
    justifyContent: 'center',
    marginBottom: space[3],
  },
  stripeText: { fontFamily: fonts[800], fontSize: 13, letterSpacing: 0.8 },
});
