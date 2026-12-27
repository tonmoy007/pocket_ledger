import { CAPTURE_TIMEOUT_MS, READY_TIMEOUT_MS, captureFailureOf, createShutter } from '@/domain/receipt/camera-shutter';

type Photo = { uri: string };
const coded = (code: string) => Object.assign(new Error(code), { code });
const photo = (uri: string): Promise<Photo> => Promise.resolve({ uri });
const never = () => new Promise<Photo>(() => undefined);

/** A camera whose view answers each photo from a script; a new view starts the next script. */
function setup(...views: (() => Promise<Photo>)[][]) {
  const discarded: string[] = [];
  let view = 0;
  let calls = 0;
  const cameraFor = (script: (() => Promise<Photo>)[]) => ({
    takePictureAsync: () => {
      calls += 1;
      return (script.shift() ?? (() => photo('spare')))();
    },
  });
  const shutter = createShutter<Photo, object>({
    restart: () => {
      view += 1;
      shutter.attach(cameraFor(views[view] ?? []));
      setTimeout(() => shutter.setReady(true), 100);
    },
    discard: (late) => discarded.push(late.uri),
  });
  shutter.attach(cameraFor(views[0] ?? []));
  shutter.setReady(true);
  return { shutter, discarded, restarts: () => view, calls: () => calls };
}

describe('createShutter', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('takes a photo at once when the camera answers', async () => {
    const { shutter, restarts } = setup([() => photo('a')]);
    await expect(shutter.take({})).resolves.toEqual({ ok: true, photo: { uri: 'a' } });
    expect(restarts()).toBe(0);
  });

  it('waits for the camera instead of failing before it is ready', async () => {
    const { shutter, calls } = setup([() => photo('a')]);
    shutter.setReady(false);
    const taken = shutter.take({});
    await jest.advanceTimersByTimeAsync(1000);
    expect(calls()).toBe(0);
    shutter.setReady(true);
    await expect(taken).resolves.toMatchObject({ ok: true });
  });

  it('never asks for two photos at the same time', async () => {
    let finish: (value: Photo) => void = () => undefined;
    const { shutter, calls } = setup([() => new Promise<Photo>((resolve) => (finish = resolve)), () => photo('b')]);
    const first = shutter.take({});
    const second = shutter.take({});
    await jest.advanceTimersByTimeAsync(500);
    expect(calls()).toBe(1);
    finish({ uri: 'a' });
    await expect(first).resolves.toMatchObject({ photo: { uri: 'a' } });
    await expect(second).resolves.toMatchObject({ photo: { uri: 'b' } });
  });

  it('tries again after a failed photo, without a new camera', async () => {
    const { shutter, restarts } = setup([() => Promise.reject(coded('ERR_CAMERA_IMAGE_CAPTURE')), () => photo('b')]);
    const taken = shutter.take({});
    await jest.advanceTimersByTimeAsync(300);
    await expect(taken).resolves.toMatchObject({ photo: { uri: 'b' } });
    expect(restarts()).toBe(0);
  });

  it('replaces a camera that refuses every photo', async () => {
    const busy = () => Promise.reject(coded('ERR_CAMERA_NOT_READY'));
    const { shutter, restarts } = setup([busy, busy, busy, busy], [() => photo('new')]);
    const taken = shutter.take({});
    await jest.advanceTimersByTimeAsync(1000);
    await expect(taken).resolves.toMatchObject({ photo: { uri: 'new' } });
    expect(restarts()).toBe(1);
  });

  it('replaces a camera that never answers, and deletes a photo that comes too late', async () => {
    const slow = () => new Promise<Photo>((resolve) => setTimeout(() => resolve({ uri: 'late' }), CAPTURE_TIMEOUT_MS + 2000));
    const { shutter, discarded, restarts } = setup([slow], [() => photo('new')]);
    const taken = shutter.take({});
    await jest.advanceTimersByTimeAsync(CAPTURE_TIMEOUT_MS + 500);
    await expect(taken).resolves.toMatchObject({ photo: { uri: 'new' } });
    await jest.advanceTimersByTimeAsync(3000);
    expect(discarded).toEqual(['late']);
    expect(restarts()).toBe(1);
  });

  it('gives up with the reason when a new camera fails too, and the next photo can still work', async () => {
    const fail = () => Promise.reject(coded('ERR_CAMERA_IMAGE_CAPTURE'));
    const { shutter } = setup([fail, fail], [fail, fail, () => photo('later')]);
    const taken = shutter.take({});
    await jest.advanceTimersByTimeAsync(3000);
    await expect(taken).resolves.toEqual({ ok: false, reason: 'capture' });
    await expect(shutter.take({})).resolves.toMatchObject({ photo: { uri: 'later' } });
  });

  it('does not hang when no camera ever becomes ready', async () => {
    const { shutter } = setup([never, never], [never]);
    const taken = shutter.take({});
    await jest.advanceTimersByTimeAsync(4 * (CAPTURE_TIMEOUT_MS + READY_TIMEOUT_MS));
    await expect(taken).resolves.toEqual({ ok: false, reason: 'timeout' });
  });

  it('stops when the screen closes or the photo is no longer wanted', async () => {
    const { shutter, calls } = setup([() => photo('a')]);
    await expect(shutter.take({}, () => false)).resolves.toEqual({ ok: false, reason: 'closed' });
    shutter.setReady(false);
    const waiting = shutter.take({});
    await jest.advanceTimersByTimeAsync(10);
    shutter.close();
    await expect(waiting).resolves.toEqual({ ok: false, reason: 'closed' });
    expect(calls()).toBe(0);
  });
});

describe('captureFailureOf', () => {
  it.each([
    ['ERR_CAMERA_NOT_READY', 'busy'],
    ['ERR_CAMERA_OUTPUT_NOT_READY', 'not_ready'],
    ['ERR_CAMERA_IMAGE_CAPTURE', 'capture'],
    ['ERR_CAMERA_SAVING_IMAGE', 'save'],
    ['ERR_SOMETHING_ELSE', 'unknown'],
  ])('names %s', (code, reason) => expect(captureFailureOf(coded(code))).toBe(reason));
  it('accepts anything thrown', () => expect(captureFailureOf(null)).toBe('unknown'));
});
