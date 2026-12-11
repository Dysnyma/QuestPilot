import { acknowledgePracticeRestore, getPendingPracticeRestore } from '../../api';
import { restorePracticeBackup } from '../practice/practiceDraft';

export const practiceRestoreKey = ['pending-practice-restore'] as const;

export async function completePracticeRestore() {
  const pending = await getPendingPracticeRestore();
  if (pending) {
    restorePracticeBackup(pending.progress, pending.receipt);
    await acknowledgePracticeRestore(pending.receipt);
  }
  return null;
}
