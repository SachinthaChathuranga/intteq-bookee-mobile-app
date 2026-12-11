import { QueryClient } from '@tanstack/react-query';

export const mobileQueries = new QueryClient();
export const refreshBookeeMoney = () => mobileQueries.invalidateQueries({ queryKey: ['bookee-finance'] });
