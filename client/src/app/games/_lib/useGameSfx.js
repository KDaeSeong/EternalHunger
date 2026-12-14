'use client';

import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { inferGameActionSemantic } from './gameActionSemantics';
import { resolveGameAudioTheme } from './gameAudioThemes';
import { cueProfile, THEME_SPATIAL_MIXES } from './gameSfxProfiles';
import { GAME_BGM_DUCK_EVENT } from './gameBgmPreferences';
import {
  GAME_SFX_PREFERENCE_EVENT,
  gameSfxPreferenceKey,
  readGameSfxPreference,
  writeGameSfxPreference,
} from './gameSfxPreferences';

let sharedSfxSession = null;

function cueDuckEnvelope(profile) {
  const durationMs = Math.ceil(Math.max(
    0.08,
    ...profile.map((spec) => Number(spec.start || 0) + Number(spec.duration || 0.06)),
  ) * 1000) + 110;
  return {
    durationMs,
    multiplier: profile.length >= 3 ? 0.3 : profile.length === 2 ? 0.42 : 0.58,
  };
}

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextCtor) return null;
  return AudioContextCtor;
}

function createSfxReverbImpulse(ctx) {
  const duration = 0.34;
  const frameCount = Math.max(1, Math.ceil(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(2, frameCount, ctx.sampleRate);
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const samples = buffer.getChannelData(channel);
    for (let index = 0; index < frameCount; index += 1) {
      const decay = Math.pow(1 - index / frameCount, 3.2);
      samples[index] = (Math.random() * 2 - 1) * decay;
    }
  }
  return buffer;
}

function createSfxSession(AudioContextCtor) {
  const ctx = new AudioContextCtor();
  const dryGain = ctx.createGain();
  const convolver = ctx.createConvolver();
  const wetGain = ctx.createGain();
  const compressor = ctx.createDynamicsCompressor();

  dryGain.gain.value = 0.94;
  convolver.buffer = createSfxReverbImpulse(ctx);
  wetGain.gain.value = 0.72;
  compressor.threshold.value = -16;
  compressor.knee.value = 12;
  compressor.ratio.value = 4;
  compressor.attack.value = 0.004;
  compressor.release.value = 0.16;

  dryGain.connect(compressor);
  convolver.connect(wetGain);
  wetGain.connect(compressor);
  compressor.connect(ctx.destination);
  return { compressor, convolver, ctx, dryGain };
}

function getSharedSfxSession() {
  const AudioContextCtor = getAudioContext();
  if (!AudioContextCtor) return null;
  if (!sharedSfxSession || sharedSfxSession.ctx.state === 'closed') {
    sharedSfxSession = createSfxSession(AudioContextCtor);
  }
  return sharedSfxSession;
}

function sfxSpatialMix(theme, voiceCount) {
  const base = THEME_SPATIAL_MIXES[String(theme || 'default')] || THEME_SPATIAL_MIXES.default;
  return {
    panSpread: base.panSpread,
    reverb: Math.min(0.28, base.reverb + Math.max(0, Number(voiceCount || 1) - 2) * 0.015),
  };
}

function connectSfxVoice(session, output, spec, mix, voiceIndex, voiceCount, start) {
  const { ctx } = session;
  let spatialOutput = output;
  const connections = [output];
  if (typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    connections.push(panner);
    const normalizedIndex = voiceCount > 1 ? (voiceIndex / (voiceCount - 1)) * 2 - 1 : 0;
    const pan = Number.isFinite(Number(spec.pan))
      ? Math.max(-1, Math.min(1, Number(spec.pan)))
      : normalizedIndex * mix.panSpread;
    panner.pan.setValueAtTime(pan, start);
    output.connect(panner);
    spatialOutput = panner;
  }

  const reverbSend = ctx.createGain();
  connections.push(reverbSend);
  reverbSend.gain.setValueAtTime(
    Math.max(0, Math.min(0.34, Number(spec.reverb ?? mix.reverb))),
    start,
  );
  spatialOutput.connect(session.dryGain);
  spatialOutput.connect(reverbSend);
  reverbSend.connect(session.convolver);
  return () => connections.forEach(node => node.disconnect());
}

function playNoiseVoice(session, spec, volume, spatial) {
  const { ctx } = session;
  const start = ctx.currentTime + 0.004 + Number(spec.start || 0);
  const duration = Math.max(0.025, Number(spec.duration || 0.06));
  const end = start + duration;
  const frameCount = Math.max(1, Math.ceil(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, frameCount, ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  const source = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  const peakGain = Math.max(0.001, Number(volume || 0.12) * Number(spec.gain || 0.08));

  for (let index = 0; index < frameCount; index += 1) {
    samples[index] = (Math.random() * 2 - 1) * (1 - index / frameCount);
  }
  source.buffer = buffer;
  filter.type = spec.filterType || 'bandpass';
  filter.frequency.setValueAtTime(Number(spec.frequency || 900), start);
  filter.Q.setValueAtTime(Number(spec.q || 1), start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(peakGain, start + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  source.connect(filter);
  filter.connect(gain);
  const disconnect = connectSfxVoice(session, gain, spec, spatial.mix, spatial.index, spatial.count, start);
  source.onended = () => { source.disconnect(); filter.disconnect(); disconnect(); };
  source.start(start);
  source.stop(end + 0.01);
}

function playVoice(session, spec, volume, spatial) {
  if (spec.source === 'noise') {
    playNoiseVoice(session, spec, volume, spatial);
    return;
  }
  const { ctx } = session;
  const start = ctx.currentTime + 0.004 + Number(spec.start || 0);
  const duration = Math.max(0.025, Number(spec.duration || 0.06));
  const end = start + duration;
  const peakGain = Math.max(0.001, Number(volume || 0.12) * Number(spec.gain || 0.1));
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();

  oscillator.type = spec.type || 'sine';
  oscillator.frequency.setValueAtTime(Number(spec.frequency || 440), start);
  if (spec.endFrequency) {
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, Number(spec.endFrequency)), end);
  }

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(peakGain, start + 0.009);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);

  oscillator.connect(gain);
  const disconnect = connectSfxVoice(session, gain, spec, spatial.mix, spatial.index, spatial.count, start);
  oscillator.onended = () => { oscillator.disconnect(); disconnect(); };
  oscillator.start(start);
  oscillator.stop(end + 0.025);
}

export default function useGameSfx({ enabled = true, theme = 'auto', volume = 0.16, resolveProfile } = {}) {
  const pathname = usePathname();
  const lastPlayedAtRef = useRef(0);
  const resolvedTheme = useMemo(() => resolveGameAudioTheme(theme, pathname), [pathname, theme]);

  return useCallback((cue = 'click') => {
    if (!enabled || !readGameSfxPreference(resolvedTheme) || !(volume > 0)) return;
    const nowMs = Date.now();
    if (nowMs - lastPlayedAtRef.current < 28) return;
    lastPlayedAtRef.current = nowMs;
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.gameSfxCue = String(cue || 'click');
      document.documentElement.dataset.gameSfxTheme = resolvedTheme;
    }

    try {
      const session = getSharedSfxSession();
      if (!session) return;
      if (session.ctx.state === 'suspended') void session.ctx.resume().then(() => {
        if (typeof document !== 'undefined') document.documentElement.dataset.gameSfxState = session.ctx.state;
      }).catch(() => {});
      const profile = resolveProfile?.(cue) ?? cueProfile(cue, resolvedTheme);
      if (!profile.length) return;
      const spatialMix = sfxSpatialMix(resolvedTheme, profile.length);
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.gameSfxMix = 'stereo-reverb';
        document.documentElement.dataset.gameSfxVoices = String(profile.length);
        document.documentElement.dataset.gameSfxState = session.ctx.state;
        document.documentElement.dataset.gameSfxSerial = String(Number(document.documentElement.dataset.gameSfxSerial || 0) + 1);
      }
      window.dispatchEvent(new CustomEvent(GAME_BGM_DUCK_EVENT, {
        detail: cueDuckEnvelope(profile),
      }));
      profile.forEach((spec, index) => playVoice(session, spec, volume, {
        count: profile.length,
        index,
        mix: spatialMix,
      }));
    } catch {
      // Audio failures should never block gameplay.
    }
  }, [enabled, resolvedTheme, volume, resolveProfile]);
}

export function useGameSfxPreference({ theme = 'auto' } = {}) {
  const pathname = usePathname();
  const resolvedTheme = useMemo(() => resolveGameAudioTheme(theme, pathname), [pathname, theme]);
  const subscribe = useCallback((notify) => {
    const handlePreference = (event) => {
      if (event?.detail?.theme && event.detail.theme !== resolvedTheme) return;
      notify();
    };
    const handleStorage = (event) => {
      if (event.key !== gameSfxPreferenceKey(resolvedTheme)) return;
      notify();
    };

    window.addEventListener(GAME_SFX_PREFERENCE_EVENT, handlePreference);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(GAME_SFX_PREFERENCE_EVENT, handlePreference);
      window.removeEventListener('storage', handleStorage);
    };
  }, [resolvedTheme]);
  const getSnapshot = useCallback(() => readGameSfxPreference(resolvedTheme), [resolvedTheme]);
  const getServerSnapshot = useCallback(() => true, []);
  const enabled = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const setPreference = useCallback((nextEnabled) => {
    const next = writeGameSfxPreference(resolvedTheme, nextEnabled);
    window.dispatchEvent(new CustomEvent(GAME_SFX_PREFERENCE_EVENT, {
      detail: { enabled: next, theme: resolvedTheme },
    }));
    return next;
  }, [resolvedTheme]);

  const toggle = useCallback(
    () => setPreference(!readGameSfxPreference(resolvedTheme)),
    [resolvedTheme, setPreference],
  );

  return {
    enabled,
    resolvedTheme,
    setPreference,
    toggle,
  };
}

export function isDisabledGameSfxControl(control) {
  if (!control) return true;
  return control.hasAttribute('disabled')
    || control.getAttribute('aria-disabled') === 'true'
    || control.getAttribute('data-disabled') === 'true';
}

export function getGameSfxCueFromControl(control) {
  const explicitCue = String(control?.getAttribute('data-game-sfx') || '').trim();
  if (explicitCue === 'off') return '';
  if (explicitCue) return explicitCue;

  const tagName = String(control?.tagName || '').toLowerCase();
  const role = String(control?.getAttribute('role') || '').toLowerCase();
  const className = String(control?.getAttribute('class') || '').toLowerCase();

  if (role === 'tab') return 'tab';
  if (tagName === 'summary') return 'toggle';
  if (className.includes('danger') || className.includes('delete') || className.includes('reset')) return 'warning';
  const semantic = inferGameActionSemantic(
    control?.textContent,
    control?.getAttribute('aria-label'),
    control?.getAttribute('title'),
  );
  if (semantic.kind !== 'action') return semantic.cue;
  if (tagName === 'a') return 'nav';
  if (className.includes('primary') || className.includes('save')) return 'confirm';
  return 'click';
}

export function useGameSfxEventHandlers(options) {
  const playGameSfx = useGameSfx(options);
  const handleGameSfxPointerDownCapture = useCallback((event) => {
    const target = event.target instanceof Element ? event.target : null;
    const control = target?.closest('button, a, summary, [role="tab"], [data-game-sfx]');
    if (!control || !event.currentTarget.contains(control) || isDisabledGameSfxControl(control)) return;
    const cue = getGameSfxCueFromControl(control);
    if (cue) playGameSfx(cue);
  }, [playGameSfx]);
  const handleGameSfxChangeCapture = useCallback((event) => {
    const target = event.target instanceof Element ? event.target : null;
    const control = target?.closest('select, input[type="checkbox"], input[type="radio"], input[type="range"], [data-game-sfx-change]');
    if (!control || !event.currentTarget.contains(control) || isDisabledGameSfxControl(control)) return;
    const explicitCue = String(control.getAttribute('data-game-sfx-change') || '').trim();
    if (explicitCue === 'off' || control.getAttribute('data-game-sfx') === 'off') return;
    playGameSfx(explicitCue || 'select');
  }, [playGameSfx]);

  return {
    handleGameSfxChangeCapture,
    handleGameSfxPointerDownCapture,
    playGameSfx,
  };
}
