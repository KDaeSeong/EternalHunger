import { projectTeamEvents } from '../_lib/teamObserverRuntime';

export function createTeamObserverEventProjection(ids) {
  const memberIds = new Set(ids);
  const cache = new WeakMap();

  return {
    memberIds,
    project(events) {
      return projectTeamEvents(events, memberIds, cache);
    },
  };
}
