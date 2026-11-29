import { useEffect } from 'react';
import { AccessibilityInfo } from 'react-native';
import { useAssignments } from '../state/AssignmentsContext';
import { useToast } from './SheetHost';

/**
 * A server rejection shows once, as a toast ("Dispatch already updated this job. Showing the latest.").
 * The copy comes from userMessage (see flushOutbox); toasts aren't focusable, so it is also announced.
 */
export function NoticeToasts() {
  const { notice, dismissNotice } = useAssignments();
  const toast = useToast();
  useEffect(() => {
    if (!notice) return;
    toast({ text: notice });
    AccessibilityInfo.announceForAccessibility(notice);
    dismissNotice();
  }, [notice, toast, dismissNotice]);
  return null;
}
