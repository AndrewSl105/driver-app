import { useEffect, useState } from 'react';
import { biometrics } from '../../../shared/lib/biometrics';
import { safetyChip, userMessage } from '../../../shared/api/errors';
import { actionCopy, emptyCopy } from '../../../shared/lib/copy';
import { useAssignments } from '../../../entities/assignment';
import { useAuth, useAuthFlow } from '../../../entities/session';
import { useSheet, useToast } from '../../../shared/ui/SheetHost';
import { StateView } from '../../../shared/ui/states';

export const SESSION_SHEET_ID = 'session-expired';
/** Above the dispatcher change (ChangeAlert) and the head-count sheet: nothing can pre-empt it. */
export const SESSION_SHEET_PRIORITY = 1000;

/**
 * 401: a blocking sheet over whatever the driver was doing. The outbox is per driver and stays on disk;
 * the chip says how many updates wait, and they flush after sign-in.
 */
export function SessionExpiredPrompt() {
  const { sessionExpired } = useAuthFlow();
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
  const { account } = useAuth();
  const { renewTried, resumeSession, reauthenticate } = useAuthFlow();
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
