import { useMemo, useState } from 'react';
import {
  CUSTOM_PARTICIPANT_PRESET_ID,
  PARTICIPANT_PRESET_SELECTED_KEY,
  RANDOM_PARTICIPANT_PRESET_ID,
  getInitialParticipantPresetId,
  readLocalParticipantPresets,
} from './participantPresetRuntime';
import { createParticipantPresetActionRuntime } from './participantPresetActionRuntime';
import { saveGuestCharacterBeforeMatch } from './guestCharacterProfileRuntime';

function getInitialParticipantPresetName() {
  const selectedId = getInitialParticipantPresetId();
  if (selectedId === RANDOM_PARTICIPANT_PRESET_ID) return '';
  const preset = readLocalParticipantPresets()
    .find((row) => String(row?.id || '') === String(selectedId));
  return preset?.name || '';
}

function getInitialParticipantSelectionMode() {
  const presetId = getInitialParticipantPresetId();
  if (presetId === RANDOM_PARTICIPANT_PRESET_ID) return 'random';
  const exists = readLocalParticipantPresets().some((preset) => String(preset?.id || '') === presetId);
  if (!exists) return 'random';
  return presetId === CUSTOM_PARTICIPANT_PRESET_ID ? 'custom' : 'preset';
}

export function useSimulationParticipantPresets({
  transient = false,
  activeMap,
  candidateSurvivors,
  day,
  isAdvancing,
  isGameOver,
  isRunLocked,
  replayMode,
  matchSec,
  publicItems,
  settings,
  survivors,
  actions = {},
} = {}) {
  const [participantPresets, setParticipantPresets] = useState(readLocalParticipantPresets);
  const [selectedParticipantPresetIdRaw, setSelectedParticipantPresetId] = useState(getInitialParticipantPresetId);
  const [participantPresetName, setParticipantPresetName] = useState(getInitialParticipantPresetName);
  const [participantSelectionMode, setParticipantSelectionMode] = useState(getInitialParticipantSelectionMode);

  const selectedParticipantPresetId = useMemo(() => {
    const rawId = String(selectedParticipantPresetIdRaw || RANDOM_PARTICIPANT_PRESET_ID);
    if (rawId === RANDOM_PARTICIPANT_PRESET_ID) return RANDOM_PARTICIPANT_PRESET_ID;
    return participantPresets.some((preset) => String(preset?.id || '') === rawId)
      ? rawId
      : RANDOM_PARTICIPANT_PRESET_ID;
  }, [participantPresets, selectedParticipantPresetIdRaw]);

  const saveSelectedParticipantPresetId = (presetId) => {
    const nextId = String(presetId || RANDOM_PARTICIPANT_PRESET_ID);
    setSelectedParticipantPresetId(nextId);
    if (transient) return;
    try {
      window.localStorage.setItem(PARTICIPANT_PRESET_SELECTED_KEY, nextId);
    } catch {}
  };

  function getParticipantPresetActions() {
    return createParticipantPresetActionRuntime({
      state: {
        transient,
        candidateSurvivors,
        day,
        isAdvancing,
        isGameOver,
        matchSec,
        participantPresetName,
        participantPresets,
        selectedParticipantPresetId,
        settings,
        survivors,
      },
      actions: {
        ...actions,
        saveSelectedParticipantPresetId,
        setParticipantPresetName,
        setParticipantPresets,
        setParticipantSelectionMode,
      },
    });
  }

  function applyParticipantPresetToCurrent(presetId = selectedParticipantPresetId) {
    return getParticipantPresetActions().applyParticipantPresetToCurrent(presetId);
  }

  function applyCustomParticipantRoster(draft) {
    return getParticipantPresetActions().applyCustomParticipantRoster(draft);
  }

  function saveCurrentParticipantPreset() {
    return getParticipantPresetActions().saveCurrentParticipantPreset();
  }

  function deleteSelectedParticipantPreset() {
    return getParticipantPresetActions().deleteSelectedParticipantPreset();
  }

  return {
    saveLocalCharacter: (actorId, draft) => saveGuestCharacterBeforeMatch({ actorId, draft,
      state: { activeMap, candidateSurvivors, day, matchSec, publicItems, survivors, isAdvancing, isGameOver, isRunLocked, replayMode, transient }, actions }),
    applyCustomParticipantRoster,
    applyParticipantPresetToCurrent,
    deleteSelectedParticipantPreset,
    participantPresetName,
    participantPresets,
    participantSelectionMode,
    saveCurrentParticipantPreset,
    saveSelectedParticipantPresetId,
    selectedParticipantPresetId,
    setParticipantPresetName,
    setParticipantPresets,
    setSelectedParticipantPresetId,
  };
}
