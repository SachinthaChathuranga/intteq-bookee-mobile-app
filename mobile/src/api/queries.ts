import { QueryClient } from '@tanstack/react-query';

export const mobileQueries = new QueryClient();
export const refreshBookeeMoney = () => mobileQueries.invalidateQueries({ queryKey: ['bookee-finance'] });
export const bookeeReviewQueryKey = ['bookee-review-prompts'] as const;
export const refreshBookeeReviews = () => mobileQueries.invalidateQueries({ queryKey: bookeeReviewQueryKey });
