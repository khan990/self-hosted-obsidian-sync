// Server state. Overview, clients and vault figures are polled; the rest is refetched on focus and after a change.

import { QueryClient, keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api } from './api.ts';
import { rangeOf } from './format.ts';
import type { RangeKey } from './format.ts';

/** How often the live figures are asked for again. */
export const POLL_MS = 5000;

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // An answer from the server is final; only a request that did not arrive is tried again.
        retry: (failures, error) => !(error instanceof ApiError) && failures < 2,
        refetchOnWindowFocus: true,
      },
    },
  });
}

export function useOverview(range: RangeKey) {
  return useQuery({
    queryKey: ['overview', range],
    // The range is worked out for every request, so "today" moves on at midnight.
    queryFn: () => api.overview(rangeOf(range)),
    refetchInterval: POLL_MS,
    placeholderData: keepPreviousData,
  });
}

export function useClients() {
  return useQuery({ queryKey: ['clients'], queryFn: api.clients, refetchInterval: POLL_MS });
}

export function useVaults() {
  return useQuery({ queryKey: ['vaults'], queryFn: api.vaults, refetchInterval: POLL_MS });
}

export function useUsers() {
  return useQuery({ queryKey: ['users'], queryFn: api.users });
}

export function useUser(name: string, range: RangeKey) {
  return useQuery({
    queryKey: ['user', name, range],
    queryFn: () => api.user(name, rangeOf(range)),
    placeholderData: (previous) => (previous?.name === name ? previous : undefined),
  });
}

export function useServerHealth() {
  return useQuery({ queryKey: ['health'], queryFn: api.healthy, refetchInterval: 15_000, retry: false });
}

/** A change sent to the server. Everything shown is fetched again once it is accepted. */
export function useChange<Input, Output = unknown>(change: (input: Input) => Promise<Output>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: change,
    onSuccess: () => queryClient.invalidateQueries(),
  });
}
