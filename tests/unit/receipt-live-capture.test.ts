import {
  HINT_HOLD_MS,
  INITIAL_LIGHT,
  INITIAL_MOTION,
  STEADY_FOR_MS,
  TOO_FAST_AFTER_MS,
  addLightSample,
  addMotionSample,
  choosePictureSize,
  isMovingTooFast,
  isSteady,
  nextShownHint,
  shouldSuggestLight,
  showHint,
} from '@/domain/receipt/live-capture';

describe('choosePictureSize', () => {
  it('prefers the largest 4:3 size with a short side of 1080 to 1600 px', () => {
    expect(choosePictureSize(['4000x3000', '1920x1080', '1600x1200', '2048x1536', '1280x960'])).toBe('2048x1536');
  });

  it('takes a non-4:3 size in range when no 4:3 size fits', () => {
    expect(choosePictureSize(['4000x3000', '1920x1080', '640x480'])).toBe('1920x1080');
  });

  it('falls back to the smallest size above the range', () => {
    expect(choosePictureSize(['4000x3000', '3264x2448', '640x480'])).toBe('3264x2448');
  });

  it('keeps the default when nothing is usable', () => {
    expect(choosePictureSize(['640x480', 'Photo', ''])).toBeNull();
    expect(choosePictureSize([])).toBeNull();
  });
});

describe('steadiness', () => {
  it('is steady only after the phone stays still long enough', () => {
    let state = addMotionSample(INITIAL_MOTION, { x: 0.05, y: 0, z: 0.02 }, 1000);
    expect(isSteady(state, 1000 + STEADY_FOR_MS - 1)).toBe(false);
    expect(isSteady(state, 1000 + STEADY_FOR_MS)).toBe(true);
    state = addMotionSample(state, { x: 0.1, y: 0.05, z: 0 }, 1100);
    expect(state.steadySince).toBe(1000);
  });

  it('resets on movement and reports sustained movement', () => {
    let state = addMotionSample(INITIAL_MOTION, { x: 0.05, y: 0, z: 0 }, 0);
    state = addMotionSample(state, { x: 0.6, y: 0.2, z: 0 }, 200);
    expect(isSteady(state, 400)).toBe(false);
    expect(isMovingTooFast(state, 200 + TOO_FAST_AFTER_MS - 1)).toBe(false);
    state = addMotionSample(state, { x: 0.8, y: 0, z: 0 }, 1000);
    expect(isMovingTooFast(state, 200 + TOO_FAST_AFTER_MS)).toBe(true);
  });

  it('ignores broken samples', () => {
    const state = addMotionSample(INITIAL_MOTION, { x: Number.NaN, y: 0, z: 0 }, 0);
    expect(state).toBe(INITIAL_MOTION);
  });
});

describe('hints that do not flicker', () => {
  it('keeps "move down" after a single "hold steady" frame', () => {
    let state = showHint('move_down', 0);
    state = nextShownHint(state, 'hold_steady', 100);
    expect(state.shown).toBe('move_down');
    state = nextShownHint(state, 'move_down', 200);
    expect(state.shown).toBe('move_down');
    state = nextShownHint(state, 'hold_steady', 300);
    expect(state.shown).toBe('move_down');
  });

  it('switches after two frames in a row or after the hold time', () => {
    let state = nextShownHint(showHint('move_down', 0), 'hold_steady', 100);
    expect(nextShownHint(state, 'hold_steady', 200).shown).toBe('hold_steady');
    state = nextShownHint(showHint('move_down', 0), 'hold_steady', 100);
    // One more frame of a different calm hint restarts the count.
    state = nextShownHint(state, 'start_at_top', 150);
    expect(state.shown).toBe('move_down');
    expect(nextShownHint(state, 'start_at_top', 150 + HINT_HOLD_MS).shown).toBe('start_at_top');
  });

  it('shows hints that need action at once', () => {
    const state = showHint('move_down', 0);
    expect(nextShownHint(state, 'go_back_up', 10).shown).toBe('go_back_up');
    expect(nextShownHint(state, 'ready', 10).shown).toBe('ready');
    expect(nextShownHint(state, 'full', 10).shown).toBe('full');
  });

  it('leaves the opening hint as soon as scanning starts', () => {
    expect(nextShownHint(showHint('start_at_top', 0), 'move_down', 5).shown).toBe('move_down');
  });
});

describe('light suggestion', () => {
  it('suggests the light after several dark frames with the light off', () => {
    let state = INITIAL_LIGHT;
    state = addLightSample(state, { readable: false, brightness: null });
    state = addLightSample(state, { readable: true, brightness: -1.5 });
    expect(shouldSuggestLight(state, false)).toBe(false);
    state = addLightSample(state, { readable: false, brightness: null });
    expect(shouldSuggestLight(state, false)).toBe(true);
    expect(shouldSuggestLight(state, true)).toBe(false);
  });

  it('trusts the measured brightness over readability and resets on a good frame', () => {
    let state = addLightSample(INITIAL_LIGHT, { readable: false, brightness: 4 });
    expect(state.darkFrames).toBe(0);
    state = addLightSample({ darkFrames: 5 }, { readable: true, brightness: null });
    expect(state.darkFrames).toBe(0);
  });
});
