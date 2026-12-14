import sampleService from '../../_data/sampleService.json';
import sampleSegments from '../../_data/sampleSegments.json';
import sampleTrack from '../../_data/sampleTrack.json';

export const GAME_SLUG = 'rail3d-sim';
export const QUICK_SAVE_SLOT = 'rail3d-sim-main';
export const SAVE_VERSION = 'rail3d-sim-v1';

export const TRACK = sampleTrack;
export const SERVICE = sampleService;
export const SEGMENTS = sampleSegments.segments || [];

export const DEFAULT_STEP_SECONDS = 30;
