import { useQuery } from '@tanstack/react-query';
import { bookee } from '../../api/bookee';
import { ApiError } from '../../api/client';
import { bookeeReviewQueryKey } from '../../api/queries';

export interface UnratedVisit {
  id: string;
  appointmentId: string | null;
  queueEntryId: string | null;
  branchId: string;
  branchName: string;
  salonName: string;
  barberName: string;
}

type VisitHistoryRow = UnratedVisit & { stars: number | null; barberId: string };
const noVisits: UnratedVisit[] = [];

export function useUnratedVisits(userId: string, enabled: boolean) {
  const queryKey = [...bookeeReviewQueryKey, userId] as const;
  const query = useQuery({
    queryKey,
    enabled: enabled && Boolean(userId),
    queryFn: async () => {
      try {
        return await bookee<UnratedVisit[]>('/customer/visits/unrated');
      } catch (error) {
        // Older API builds expose unreviewed visits through the existing history endpoint.
        if (!(error instanceof ApiError) || error.status !== 404) throw error;
        const { items } = await bookee<{ items: VisitHistoryRow[] }>('/customer/visits/history?limit=50');
        return items.filter((visit) => visit.stars == null && visit.barberId !== userId);
      }
    },
  });
  return enabled ? query.data ?? noVisits : noVisits;
}
