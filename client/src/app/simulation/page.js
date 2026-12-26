'use client';

import { useState } from 'react';
import { GameplayPerksEnabledContext } from '../../hooks/useGameplayPerks';
import SimulationHydrationPanel from './_components/SimulationHydrationPanel';
import SimulationPageView from './_components/SimulationPageView';
import { useSimulationPageController } from './_lib/useSimulationPageController';
import { useObserverMemoryLifetime } from './_components/useObserverMemoryLifetime';
import '../../styles/ERSimulation.css';

export default function SimulationPage({
  evaluationMode = false,
  evaluationCode = '',
  evaluationSeed = '',
} = {}) {
  const [session, setSession] = useState({ key: 0, mode: 'new', record: null });
  const openRecord = (mode, record) => setSession((current) => ({ key: current.key + 1, mode, record }));
  return <GameplayPerksEnabledContext.Provider value={!evaluationMode && session.mode !== 'replay'}>
    <SimulationSession key={session.key}
      evaluationMode={evaluationMode}
      evaluationCode={evaluationCode}
      evaluationSeed={evaluationSeed}
      replayRecord={session.mode === 'replay' ? session.record : null}
      draftRecord={session.mode === 'variant' ? session.record : null}
      onReplay={(record) => openRecord('replay', record)}
      onVariant={(record) => openRecord('variant', record)} />
  </GameplayPerksEnabledContext.Provider>;
}

function SimulationSession({
  evaluationMode,
  evaluationCode,
  evaluationSeed,
  replayRecord,
  draftRecord,
  onReplay,
  onVariant,
}) {
  const { hasHydrated, pageViewProps } = useSimulationPageController({
    evaluationMode,
    evaluationCode,
    evaluationSeed,
    replayRecord,
    draftRecord,
    onReplay,
    onVariant,
  });
  useObserverMemoryLifetime('session', {
    journal: pageViewProps?.fullRunEventsRef?.current,
    textLog: pageViewProps?.fullLogsRef?.current,
    visibleEvents: pageViewProps?.runEvents,
    survivors: pageViewProps?.survivors,
    dead: pageViewProps?.dead,
    replayRecord: pageViewProps?.currentReplayRecord,
  });

  if (!hasHydrated) {
    return <SimulationHydrationPanel />;
  }

  return <SimulationPageView {...pageViewProps} />;
}
