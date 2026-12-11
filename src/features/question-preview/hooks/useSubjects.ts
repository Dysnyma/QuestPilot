import { useQuery } from '@tanstack/react-query';
import { getQuestionSubjects } from '../../../api';
import { queryKeys } from '../../../api/queryKeys';

export function useSubjects() {
  return useQuery({ queryKey: queryKeys.questionBanks.subjects(), queryFn: getQuestionSubjects });
}
