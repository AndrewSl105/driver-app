import { useEffect } from 'react';
import { useAssignments } from '../state/AssignmentsContext';
import { useToast } from './SheetHost';

/** A server rejection ("status was already changed elsewhere") shows once, as a toast. */
export function NoticeToasts() {
  const { notice, dismissNotice } = useAssignments();
  const toast = useToast();
  useEffect(() => {
    if (!notice) return;
    toast({ text: notice });
    dismissNotice();
  }, [notice, toast, dismissNotice]);
  return null;
}
