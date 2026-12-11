import { create, useStore } from 'zustand';
import { bookeeActions } from '../features/salon/bookeeActions';
import { bookeeWorkspace } from '../features/salon/bookeeWorkspace';
import { useMockAppStore, type MockAppState } from './mockAppStore';

export const useInteractiveMode = create<{ demo: boolean }>(() => ({ demo: false }));

type LiveActions = typeof bookeeActions;
type InteractiveState = Omit<MockAppState, keyof LiveActions> & {
  [K in keyof LiveActions]: K extends keyof MockAppState ? LiveActions[K] | MockAppState[K] : LiveActions[K];
};

const projections = new WeakMap<MockAppState, InteractiveState>();
const demoProjections = new WeakMap<MockAppState, InteractiveState>();
function projectDemo(state: MockAppState) {
  const existing = demoProjections.get(state);
  if (existing) return existing;
  const result = { ...state, signOutToAuth: () => {
    state.signOutToAuth();
    useInteractiveMode.setState({ demo: false });
  } };
  demoProjections.set(state, result);
  return result;
}
function project(state: MockAppState) {
  let value = projections.get(state);
  if (!value) {
    value = { ...state, ...bookeeActions };
    projections.set(state, value);
  }
  return value;
}

export function useInteractiveStore<T>(selector: (state: InteractiveState) => T): T {
  const demo = useInteractiveMode((state) => state.demo);
  return useStore(demo ? useMockAppStore : bookeeWorkspace, (state) => selector(demo ? projectDemo(state) : project(state)));
}

useInteractiveStore.getState = () => useInteractiveMode.getState().demo ? projectDemo(useMockAppStore.getState()) : project(bookeeWorkspace.getState());
useInteractiveStore.subscribe = (listener: (next: InteractiveState, previous: InteractiveState) => void) => useInteractiveMode.getState().demo
  ? useMockAppStore.subscribe(listener)
  : bookeeWorkspace.subscribe((next, previous) => listener(project(next), project(previous)));
