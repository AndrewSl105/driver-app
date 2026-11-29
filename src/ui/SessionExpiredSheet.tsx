import { useEffect, useState } from 'react';
import { biometrics } from '../auth/biometrics';
import { safetyChip, userMessage } from '../data/errors';
import { actionCopy, emptyCopy } from '../domain/stateCopy';
import { useAssignments } from '../state/AssignmentsContext';
import { useAuth } from '../state/AuthContext';
import { useSheet, useToast } from './SheetHost';
import { StateView } from './states';

export const SESSION_SHEET_ID = 'session-expired';
/** Above the dispatcher change (ChangeAlert) and the head-count sheet: nothing can pre-empt it. */
export const SESSION_SHEET_PRIORITY = 1000;

/**
 * 401: a blocking sheet over whatever the driver was doing. The outbox is per driver and stays on disk;
 * the chip says how many updates wait, and they flush after sign-in.
 */
export function SessionExpiredPrompt() {
  const { sessionExpired } = useAuth();
  const { open, close } = useSheet();
  useEffect(() => {
    if (!sessionExpired) {
      close(SESSION_SHEET_ID);
      return;
    }
    open({
      id: SESSION_SHEET_ID,
      priority: SESSION_SHEET_PRIORITY,
      blocking: true,
      accessibilityLabel: userMessage('unauthorized').title,
      render: () => <SessionExpiredBody />,
    });
  }, [sessionExpired, open, close]);
  return null;
}

function SessionExpiredBody() {
  const { account, renewTried, resumeSession, reauthenticate } = useAuth();
  const { outbox } = useAssignments();
  const toast = useToast();
  const [scanning, setScanning] = useState(false);
  const m = userMessage('unauthorized');
  const canFaceId = !!account?.biometricEnabled && !renewTried;

  const faceId = async () => {
    setScanning(true);
    const r = await biometrics.authenticate();
    setScanning(false);
    // Simulated: Face ID unlocks the saved session again. If the server still refuses it, the sheet
    // comes back with the password as the only way.
    if (r.success) resumeSession();
  };

  useEffect(() => {
    if (renewTried) toast({ text: emptyCopy.faceIdRenewFailed });
  }, [renewTried, toast]);

  return (
    <StateView
      icon="lock"
      tone="warn"
      title={m.title}
      body={m.body}
      safety={safetyChip(outbox.length, 'sign-in')}
      primary={{ label: actionCopy.signIn, onPress: reauthenticate }}
      secondary={canFaceId ? { label: actionCopy.useFaceId, onPress: faceId, loading: scanning } : undefined}
      align="top"
      alert
      style={{ paddingTop: 0 }}
    />
  );
}
