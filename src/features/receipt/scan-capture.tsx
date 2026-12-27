import type { CameraCapturedPicture, CameraPictureOptions } from 'expo-camera';
import { useIsFocused, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Image, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Button, Chip, Dialog, Icon, IconButton, Portal, Text, ThemeProvider } from 'react-native-paper';
import { FadeIn, FadeOut, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MotionView } from '@/components/motion-view';
import type { CaptureFailure, Shutter } from '@/domain/receipt/camera-shutter';
import {
  INITIAL_LIGHT,
  addLightSample,
  isAimed,
  isMovingTooFast,
  isSteady,
  nextShownHint,
  shouldSuggestLight,
  showHint,
  type LightState,
  type ShownHint,
} from '@/domain/receipt/live-capture';
import { defaultCameraCrop, type CameraFrame, type Crop } from '@/domain/receipt/photo-crop';
import { MAX_RECEIPT_PARTS } from '@/domain/receipt/receipt-input';
import { lastLinesRead, photoStrip, type PhotoPlace, type ScanHint, type ScanSessionState } from '@/domain/receipt/scan-session';
import { formatCount } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import type { PreparedImage } from '@/services/receipt-scanner';
import { useReceiptServices, useSettingsService } from '@/services/use-services';
import { useReceiptScanStore } from '@/stores/receipt-scan-store';
import { useSettingsStore } from '@/stores/settings-store';
import { darkTheme } from '@/theme/theme';

import { CropFrame } from './crop-frame';
import { announce, confirm, tick, warn, watchMotion, type MotionWatch } from './feedback';
import { PhotoEditor } from './photo-editor';
import { PhotoStrip } from './photo-strip';
import { useScanFlow } from './use-scan-flow';

export type CaptureMode = 'live' | 'manual';
export type CameraShutter = Shutter<CameraCapturedPicture, CameraPictureOptions>;

export interface CameraState {
  readonly ready: boolean;
  readonly torch: boolean;
  readonly onToggleTorch: () => void;
  readonly onTorchOn: () => void;
}

/**
 * `aiming`: nothing is read until the user taps Start or holds still over the receipt.
 * `scanning`: photos are taken by themselves. `found`: the total is read and the review is about to open.
 */
type LivePhase = 'aiming' | 'scanning' | 'paused' | 'found' | 'finishing';
type HintTone = 'normal' | 'warning' | 'success';

interface Hint {
  readonly key: TranslationKey;
  readonly icon: string;
  readonly tone: HintTone;
}

/** Height of the camera screen's own controls, above and below, without the safe area. */
const COVERED = { top: 124, bottom: 276 };
/** Height of the close and light buttons alone. */
const TOP_BUTTONS = 56;
/** Share of the screen that shows the end of the photo above as a guide. */
const OVERLAP_GUIDE = 0.12;
/** A short breath between frames, so the camera and the screen keep up. */
const LOOP_YIELD_MS = 60;
/** Waiting longer than this for a steady moment takes the frame anyway. */
const MAX_STEADY_WAIT_MS = 1200;
const STEADY_POLL_MS = 40;
/** After the total is found, the review opens this long later unless the user keeps scanning. */
const AUTO_OPEN_MS = 600;
const LIVE_QUALITY = 0.7;
const MANUAL_QUALITY = 0.9;
const SCRIM = 'rgba(0, 0, 0, 0.55)';
const ON_SCRIM = '#FFFFFF';

const FAILURE_KEYS: Readonly<Record<CaptureFailure, TranslationKey>> = {
  busy: 'capture.failed.busy',
  not_ready: 'capture.failed.not_ready',
  timeout: 'capture.failed.timeout',
  capture: 'capture.failed.capture',
  save: 'capture.failed.save',
  closed: 'capture.failed.not_ready',
  unknown: 'capture.failed.unknown',
};

const HINTS: Readonly<Record<ScanHint, Hint>> = {
  start_at_top: { key: 'capture.live.hint.start_at_top', icon: 'arrow-collapse-up', tone: 'normal' },
  move_down: { key: 'capture.live.hint.move_down', icon: 'arrow-down-bold', tone: 'normal' },
  go_back_up: { key: 'capture.live.hint.go_back_up', icon: 'arrow-up-bold', tone: 'warning' },
  hold_steady: { key: 'capture.live.hint.hold_steady', icon: 'hand-back-right', tone: 'normal' },
  ready: { key: 'capture.live.hint.ready', icon: 'check-circle', tone: 'success' },
  full: { key: 'capture.live.hint.full', icon: 'alert-circle', tone: 'warning' },
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** EXIF BrightnessValue when the camera reports it (APEX units), else null. */
function brightnessOf(exif: unknown): number | null {
  if (typeof exif !== 'object' || exif === null) return null;
  const value = (exif as Record<string, unknown>).BrightnessValue;
  const number = typeof value === 'string' ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : null;
}

export interface ScanCaptureProps {
  readonly shutter: CameraShutter;
  readonly camera: CameraState;
  readonly mode: CaptureMode;
  /** Null where text cannot be read on the device, so there is no automatic scan. */
  readonly onMode: ((mode: CaptureMode) => void) | null;
}

/**
 * Scans one receipt, by itself while the phone moves down or photo by photo. Both ways fill the
 * same strip of photos, so the user can see what is scanned and missing, and fix any one photo.
 */
export function ScanCapture({ shutter, camera, mode, onMode }: ScanCaptureProps) {
  const { t, language } = useTranslation();
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const view = useWindowDimensions();
  const { review } = useScanFlow();
  const settings = useSettingsService();
  const { scanner, images } = useReceiptServices();
  const [scan] = useState(() => scanner.startLive(images));
  const handedOver = useRef(false);
  const gone = useRef(false);
  const keepScanning = useRef(false);
  const [kept, setKept] = useState(false);
  const motion = useRef<MotionWatch | null>(null);
  const [session, setSession] = useState<ScanSessionState>(scan.session);
  const [phase, setPhase] = useState<LivePhase>('aiming');
  const [shown, setShown] = useState<ShownHint>(() => showHint('start_at_top', Date.now()));
  const [light, setLight] = useState<LightState>(INITIAL_LIGHT);
  const [tooFast, setTooFast] = useState(false);
  const [problem, setProblem] = useState<TranslationKey | null>(null);
  const [failure, setFailure] = useState<CaptureFailure>('unknown');
  const [busy, setBusy] = useState(false);
  /** The part of the receipt the next photo is for, when the user picked one in the strip. */
  const [place, setPlace] = useState<PhotoPlace | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [askRestart, setAskRestart] = useState(false);

  const savedCrop = useSettingsStore((state) => state.cameraCrop);
  const clearCrop = defaultCameraCrop(view.height, { top: insets.top + COVERED.top, bottom: insets.bottom + COVERED.bottom });
  const crop: Crop = savedCrop ?? clearCrop;
  // The top edge may go behind the hint, but not behind the buttons.
  const limits: Crop = { top: Math.min(clearCrop.top, (insets.top + TOP_BUTTONS) / view.height), bottom: clearCrop.bottom };
  const frame = useRef<CameraFrame>({ crop, view });
  useEffect(() => {
    frame.current = { crop, view };
  });

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      if (!handedOver.current) void scan.abandon();
    };
  }, [scan]);

  const finish = useCallback(async () => {
    if (handedOver.current) return;
    handedOver.current = true;
    setPhase('finishing');
    review(await scan.finish());
  }, [review, scan]);

  const live = mode === 'live';
  const running = live && focused && place === null && editingId === null && !askRestart && (phase === 'aiming' || phase === 'scanning');

  // The gyroscope runs only while the camera works by itself.
  useEffect(() => {
    if (!running) return;
    const watch = watchMotion();
    motion.current = watch;
    return () => {
      watch.stop();
      motion.current = null;
      setTooFast(false);
    };
  }, [running]);

  useEffect(() => {
    if (!running) return;
    let cancelled = false;

    /** Resolves once the phone has been held still over something. Without a gyroscope only Start begins the scan. */
    const waitUntilAimed = async () => {
      const watch = motion.current;
      const measured = watch !== null && (await watch.available);
      const since = Date.now();
      while (!cancelled && !(measured && isAimed(watch.current(), since, Date.now()))) await wait(STEADY_POLL_MS);
    };

    const waitUntilSteady = async () => {
      const watch = motion.current;
      if (!watch || !(await watch.available)) return;
      const from = Date.now();
      while (!cancelled && !isSteady(watch.current(), Date.now()) && Date.now() - from < MAX_STEADY_WAIT_MS) {
        setTooFast(isMovingTooFast(watch.current(), Date.now()));
        await wait(STEADY_POLL_MS);
      }
      setTooFast(false);
    };

    const loop = async () => {
      while (!cancelled) {
        await (phase === 'aiming' ? waitUntilAimed() : waitUntilSteady());
        if (cancelled) return;
        const taken = await shutter.take({ quality: LIVE_QUALITY, shutterSound: false, exif: true }, () => !cancelled);
        if (cancelled) {
          if (taken.ok) void images.discard([taken.photo.uri]);
          return;
        }
        if (!taken.ok) {
          setFailure(taken.reason);
          setProblem('capture.failed');
          setPhase('paused');
          return;
        }
        const picture = taken.photo;
        const step = await scan.add(picture.uri, frame.current);
        if (gone.current) return;
        const next = step.session;
        setSession(next);
        if (step.failure === 'unavailable') {
          setProblem('scan.unavailable');
          setPhase('paused');
          return;
        }
        if (step.failure === 'closed') return;
        if (step.failure === 'none') {
          const now = Date.now();
          setShown((current) => nextShownHint(current, next.hint, now));
          setLight((current) => addLightSample(current, { readable: next.verdict !== 'unreadable', brightness: brightnessOf(picture.exif) }));
          if (next.verdict === 'started') {
            tick();
            announce(t('capture.live.announce.started'), true);
          } else if (next.verdict === 'extended') {
            tick();
          } else if (next.verdict === 'gap' && next.hint === 'go_back_up') {
            warn();
            announce(t('capture.live.hint.go_back_up'));
          }
        }
        // The user paused, opened a photo or left while this one was read: it is kept, nothing more happens.
        if (cancelled) return;
        if (next.hint === 'ready' && !keepScanning.current) {
          confirm();
          announce(t('capture.live.announce.found'), true);
          setPhase('found');
          return;
        }
        if (phase === 'aiming' && next.rows.length > 0) {
          setPhase('scanning');
          return;
        }
        await wait(LOOP_YIELD_MS);
      }
    };

    void loop();
    return () => {
      cancelled = true;
    };
  }, [running, phase, images, scan, shutter, t]);

  // A short "got it" moment before the review slides in; Keep scanning cancels it, and so does fixing a photo.
  const opening = phase === 'found' && place === null && editingId === null && !askRestart;
  useEffect(() => {
    if (!opening) return;
    const timer = setTimeout(() => void finish(), AUTO_OPEN_MS);
    return () => clearTimeout(timer);
  }, [opening, finish]);

  const showSession = (next: ScanSessionState) => {
    setSession(next);
    setShown(showHint(next.hint, Date.now()));
  };

  /** After the user changed the scan by hand, it goes on only when they say so. */
  const settle = (next: ScanSessionState) => {
    showSession(next);
    if (phase !== 'finishing') setPhase(next.rows.length === 0 ? 'aiming' : 'paused');
  };

  const takePhoto = async () => {
    if (!camera.ready || busy) return;
    const target: PhotoPlace = place ?? { index: session.frames.length };
    setBusy(true);
    setProblem(null);
    const taken = await shutter.take({ quality: MANUAL_QUALITY, shutterSound: false }, () => !gone.current);
    if (gone.current) {
      if (taken.ok) void images.discard([taken.photo.uri]);
      return;
    }
    if (!taken.ok) {
      setBusy(false);
      setFailure(taken.reason);
      setProblem('capture.failed');
      return;
    }
    const step = await scan.place(taken.photo.uri, target, frame.current);
    if (gone.current) return;
    setBusy(false);
    const next = step.session;
    settle(next);
    if (step.failure === 'error') {
      setProblem('capture.unusable');
      return;
    }
    if (step.failure === 'none' && next.verdict === 'unreadable') {
      warn();
      setProblem(place === null ? 'capture.unread.kept' : 'capture.unread');
      return;
    }
    if (next.verdict === 'full') {
      warn();
      setProblem('capture.live.hint.full');
      return;
    }
    tick();
    setPlace(null);
  };

  const start = () => {
    setProblem(null);
    setPhase('scanning');
  };

  const toggle = () => {
    setProblem(null);
    setPhase((current) => (current === 'scanning' ? 'paused' : 'scanning'));
  };

  const keepGoing = () => {
    keepScanning.current = true;
    setKept(true);
    setShown(showHint('move_down', Date.now()));
    setPhase('scanning');
  };

  const continueAnyway = async () => {
    const next = await scan.continuePastGap();
    showSession(next);
    if (next.hint === 'ready' && !keepScanning.current) setPhase('found');
  };

  const pick = (next: PhotoPlace) => {
    setProblem(null);
    setEditingId(null);
    setPlace(next);
    if (phase === 'scanning' || phase === 'found') setPhase('paused');
  };

  const openEditor = (id: string) => {
    setProblem(null);
    setPlace(null);
    setEditingId(id);
    if (phase === 'scanning' || phase === 'found') setPhase('paused');
  };

  const remove = async (id: string) => {
    setEditingId(null);
    settle(await scan.remove(id));
  };

  const cropOne = async (id: string, next: Crop) => settle(await scan.crop(id, next));

  const scanAgain = async () => {
    setAskRestart(false);
    setProblem(null);
    setPlace(null);
    setKept(false);
    setLight(INITIAL_LIGHT);
    keepScanning.current = false;
    showSession(await scan.restart());
    setPhase('aiming');
  };

  const changeMode = () => {
    if (!onMode) return;
    setProblem(null);
    setPhase(session.rows.length === 0 ? 'aiming' : 'paused');
    onMode(live ? 'manual' : 'live');
  };

  const number = (value: number) => formatCount(value, language);
  const photos = photoStrip(session);
  const editing = photos.find((photo) => photo.id === editingId);
  const editingImage = editing ? scan.photo(editing.id) : null;
  const started = photos.length > 0;
  const finishing = phase === 'finishing';
  const byHand = !live || place !== null;
  const replaced = place !== null && 'replace' in place ? photos.findIndex((photo) => photo.id === place.replace) : -1;
  const placeIndex = place === null ? photos.length : 'index' in place ? place.index : replaced;
  const above = byHand ? photos[placeIndex - 1] : undefined;
  const full = place === null && photos.length >= MAX_RECEIPT_PARTS;
  const lastLines = lastLinesRead(session);

  const liveHint = (): Hint => {
    if (phase === 'aiming') return { key: 'capture.live.aim', icon: 'crop-free', tone: 'normal' };
    if (phase === 'paused') return { key: 'capture.live.paused', icon: 'pause-circle', tone: 'normal' };
    if (phase === 'found') return HINTS.ready;
    const calm = shown.shown === 'move_down' || shown.shown === 'hold_steady';
    if (tooFast && calm) return { key: 'capture.live.hint.too_fast', icon: 'speedometer-slow', tone: 'normal' };
    if (kept && shown.shown === 'ready') return { ...HINTS.ready, key: 'capture.live.hint.ready_kept' };
    return HINTS[shown.shown];
  };
  const placeHint = (): Hint => {
    if (replaced >= 0) return { key: 'capture.place.retake', icon: 'camera-retake', tone: 'normal' };
    return { key: placeIndex === 0 ? 'capture.place.top' : 'capture.place.gap', icon: 'camera-plus', tone: 'normal' };
  };
  const hint: Hint = finishing
    ? { key: 'capture.live.finishing', icon: 'check-circle', tone: 'success' }
    : problem
      ? { key: problem, icon: 'alert-circle', tone: 'warning' }
      : place !== null
        ? placeHint()
        : live
          ? liveHint()
          : full
            ? HINTS.full
            : started
              ? { key: 'capture.hint.next', icon: 'arrow-down-bold', tone: 'normal' }
              : { key: 'capture.hint.first', icon: 'arrow-collapse-up', tone: 'normal' };

  const canContinue = live && phase === 'scanning' && session.hint === 'go_back_up' && session.pending !== null;
  const suggestLight = running && shouldSuggestLight(light, camera.torch);

  const aboveImage = above ? scan.photo(above.id) : null;
  const overlay = (
    <>
      {above && aboveImage ? (
        <OverlapGuide image={aboveImage} until={above.crop.bottom} width={view.width} top={crop.top * view.height} height={OVERLAP_GUIDE * view.height} />
      ) : null}
      <CropFrame
        crop={crop}
        height={view.height}
        limits={limits}
        disabled={finishing}
        onChange={(next) => void settings.setCameraCrop(next).catch(() => undefined)}
        testID="capture-frame"
      />
    </>
  );

  const mainButton = byHand ? (
    <RoundButton icon="camera-iris" label={t('capture.shutter')} testID="capture-shutter" disabled={!camera.ready || busy || full || finishing} onPress={() => void takePhoto()} />
  ) : phase === 'aiming' ? (
    <Button mode="contained" icon="play" contentStyle={styles.startContent} disabled={!camera.ready} testID="capture-start" onPress={start}>
      {t('capture.live.start')}
    </Button>
  ) : (
    <RoundButton
      icon={phase === 'paused' ? 'play' : 'pause'}
      label={t(phase === 'paused' ? 'capture.live.resume' : 'capture.live.pause')}
      testID="capture-pause"
      disabled={finishing || phase === 'found'}
      onPress={toggle}
    />
  );

  return (
    <>
      <CameraChrome
        camera={camera}
        hint={t(hint.key, { max: number(MAX_RECEIPT_PARTS), n: number(replaced + 1), reason: t(FAILURE_KEYS[failure]) })}
        hintIcon={hint.icon}
        hintTone={hint.tone}
        overlay={overlay}>
        {started ? (
          <>
            <View style={styles.status} testID="capture-live-progress">
              {onMode ? (
                <>
                  <Tick done={session.progress.headerFound} label={t('capture.tick.shop')} testID="capture-tick-shop" />
                  <Tick
                    done={session.progress.itemCount > 0}
                    label={t('capture.live.items', { items: number(session.progress.itemCount) })}
                    testID="capture-tick-items"
                  />
                  <Tick done={session.progress.totalFound} label={t('capture.tick.total')} testID="capture-tick-total" />
                </>
              ) : (
                <Text variant="labelLarge" style={styles.onScrim} testID="capture-count">
                  {t('capture.count', { n: number(photos.length), max: number(MAX_RECEIPT_PARTS) })}
                </Text>
              )}
            </View>
            <PhotoStrip
              photos={photos}
              imageOf={scan.photo}
              topMissing={session.rows.length > 0 && !session.progress.headerFound}
              disabled={busy || finishing}
              onPhoto={openEditor}
              onMissing={(index) => pick({ index })}
            />
            {lastLines.length > 0 ? (
              <Text variant="labelMedium" numberOfLines={1} ellipsizeMode="middle" style={styles.onScrim} testID="capture-last-line">
                {t('capture.strip.last', { text: lastLines[lastLines.length - 1] ?? '' })}
              </Text>
            ) : null}
          </>
        ) : null}

        {suggestLight ? (
          <MotionView entering={FadeIn.reduceMotion(ReduceMotion.System)} exiting={FadeOut.reduceMotion(ReduceMotion.System)}>
            <Chip icon="flashlight" testID="capture-light" onPress={camera.onTorchOn}>
              {t('capture.live.light')}
            </Chip>
          </MotionView>
        ) : null}

        {canContinue ? (
          <Button mode="contained-tonal" icon="debug-step-over" testID="capture-continue" onPress={() => void continueAnyway()}>
            {t('capture.live.continue')}
          </Button>
        ) : null}

        {phase === 'found' && live ? (
          <Button mode="contained-tonal" icon="arrow-down" testID="capture-keep-scanning" onPress={keepGoing}>
            {t('capture.live.keep')}
          </Button>
        ) : null}

        <View style={styles.controls}>
          <View style={styles.side}>
            {started && place === null ? (
              <Button compact mode="text" icon="restart" textColor={ON_SCRIM} disabled={busy || finishing} testID="capture-restart" onPress={() => setAskRestart(true)}>
                {t('capture.restart')}
              </Button>
            ) : null}
          </View>
          {mainButton}
          <View style={[styles.side, styles.sideEnd]}>
            {place !== null ? (
              <Button mode="outlined" textColor={ON_SCRIM} disabled={busy} testID="capture-place-cancel" onPress={() => setPlace(null)}>
                {t('common.cancel')}
              </Button>
            ) : (
              <Button mode="contained" disabled={!started || busy || finishing} testID="capture-done" onPress={() => void finish()}>
                {t('capture.done')}
              </Button>
            )}
          </View>
        </View>

        {onMode && place === null && !finishing ? (
          <Button
            mode="text"
            icon={live ? 'camera' : 'camera-burst'}
            textColor={ON_SCRIM}
            disabled={busy}
            testID={live ? 'capture-mode-manual' : 'capture-mode-auto'}
            onPress={changeMode}>
            {t(live ? 'capture.mode.manual' : 'capture.mode.auto')}
          </Button>
        ) : null}
      </CameraChrome>

      <ThemeProvider theme={darkTheme}>
        {editing && editingImage ? (
          <PhotoEditor
            key={editing.id}
            photo={editing}
            image={editingImage}
            number={photos.indexOf(editing) + 1}
            onCrop={(next) => void cropOne(editing.id, next)}
            onRetake={() => pick({ replace: editing.id })}
            onRemove={() => void remove(editing.id)}
            onClose={() => setEditingId(null)}
          />
        ) : null}
      </ThemeProvider>

      <Portal>
        <Dialog visible={askRestart} onDismiss={() => setAskRestart(false)}>
          <Dialog.Title>{t('capture.restart.title')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">{t('capture.restart.body')}</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setAskRestart(false)}>{t('common.cancel')}</Button>
            <Button testID="capture-restart-confirm" onPress={() => void scanAgain()}>
              {t('capture.restart')}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </>
  );
}

interface RoundButtonProps {
  readonly icon: string;
  readonly label: string;
  readonly disabled: boolean;
  readonly testID: string;
  readonly onPress: () => void;
}

function RoundButton({ icon, label, disabled, testID, onPress }: RoundButtonProps) {
  return (
    <IconButton
      icon={icon}
      size={44}
      mode="contained"
      containerColor={darkTheme.colors.primary}
      iconColor={darkTheme.colors.onPrimary}
      disabled={disabled}
      accessibilityLabel={label}
      testID={testID}
      onPress={onPress}
    />
  );
}

/** One thing a whole receipt has: ticked once it was read. */
function Tick({ done, label, testID }: { done: boolean; label: string; testID: string }) {
  const { t } = useTranslation();
  return (
    <View style={styles.tick} accessible accessibilityLabel={`${label}: ${t(done ? 'capture.tick.found' : 'capture.tick.missing')}`} testID={testID}>
      <Icon source={done ? 'check-circle' : 'circle-outline'} size={16} color={done ? darkTheme.colors.primary : ON_SCRIM} />
      <Text variant="labelLarge" style={styles.onScrim}>
        {label}
      </Text>
    </View>
  );
}

interface OverlapGuideProps {
  readonly image: PreparedImage;
  /** The bottom edge of what was read on the photo, as a share of its height. */
  readonly until: number;
  readonly width: number;
  readonly top: number;
  readonly height: number;
}

/** The last lines of the photo above, at the top of the frame, to line the next photo up with. */
function OverlapGuide({ image, until, width, top, height }: OverlapGuideProps) {
  const { t } = useTranslation();
  const imageHeight = (width * image.height) / Math.max(1, image.width);
  return (
    <View style={[styles.guide, { top, height }]} pointerEvents="none">
      <Image
        source={{ uri: image.uri }}
        accessibilityIgnoresInvertColors
        style={[styles.guideImage, { width, height: imageHeight, bottom: -(1 - until) * imageHeight }]}
      />
      <View style={styles.guideLabel}>
        <Text variant="labelMedium" style={styles.onScrim}>
          {t('capture.overlap')}
        </Text>
      </View>
    </View>
  );
}

interface CameraChromeProps {
  readonly camera: CameraState;
  readonly hint: string;
  readonly hintIcon: string;
  readonly hintTone: HintTone;
  readonly overlay: ReactNode;
  readonly children: ReactNode;
}

function CameraChrome({ camera, hint, hintIcon, hintTone, overlay, children }: CameraChromeProps) {
  const { t } = useTranslation();
  const target = useReceiptScanStore((state) => state.target);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const hintColors =
    hintTone === 'warning'
      ? { backgroundColor: darkTheme.colors.errorContainer, color: darkTheme.colors.onErrorContainer }
      : hintTone === 'success'
        ? { backgroundColor: darkTheme.colors.primaryContainer, color: darkTheme.colors.onPrimaryContainer }
        : { backgroundColor: SCRIM, color: ON_SCRIM };

  return (
    <>
      <ThemeProvider theme={darkTheme}>{overlay}</ThemeProvider>

      <View style={[styles.top, { paddingTop: insets.top }]}>
        <View style={styles.topIcons}>
          <IconButton
            hitSlop={8}
            icon="close"
            iconColor={ON_SCRIM}
            containerColor={SCRIM}
            accessibilityLabel={t('common.close')}
            testID="capture-close"
            onPress={() => router.back()}
          />
          <IconButton
            hitSlop={8}
            icon={camera.torch ? 'flashlight' : 'flashlight-off'}
            iconColor={ON_SCRIM}
            containerColor={SCRIM}
            accessibilityLabel={t(camera.torch ? 'capture.torch.off' : 'capture.torch.on')}
            testID="capture-torch"
            onPress={camera.onToggleTorch}
          />
        </View>
        {target ? (
          <View style={[styles.hint, { backgroundColor: SCRIM }]} accessible testID="capture-attach-chip">
            <Icon source="paperclip" size={18} color={ON_SCRIM} />
            <Text variant="labelLarge" numberOfLines={1} style={[styles.hintText, { color: ON_SCRIM }]}>
              {t('attach.chip', { title: target.title })}
            </Text>
          </View>
        ) : null}
        {/* The hint has its own row, so a long Bangla hint can wrap without squeezing the buttons. */}
        <MotionView
          key={hint}
          entering={FadeIn.duration(150).reduceMotion(ReduceMotion.System)}
          style={[styles.hint, { backgroundColor: hintColors.backgroundColor }]}
          accessible
          testID="capture-hint">
          <Icon source={hintIcon} size={20} color={hintColors.color} />
          <Text variant="labelLarge" maxFontSizeMultiplier={1.6} numberOfLines={3} style={[styles.hintText, { color: hintColors.color }]}>
            {hint}
          </Text>
        </MotionView>
      </View>

      {/* The controls sit on the camera image, so they always use the dark palette. */}
      <ThemeProvider theme={darkTheme}>
        <View style={[styles.bottom, { paddingBottom: insets.bottom + 12 }]}>{children}</View>
      </ThemeProvider>
    </>
  );
}

const styles = StyleSheet.create({
  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 4,
    gap: 4,
  },
  topIcons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  hint: {
    alignSelf: 'center',
    maxWidth: '92%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  hintText: {
    flexShrink: 1,
    textAlign: 'center',
  },
  onScrim: {
    color: ON_SCRIM,
    textAlign: 'center',
  },
  guide: {
    position: 'absolute',
    left: 0,
    right: 0,
    overflow: 'hidden',
    borderBottomWidth: 2,
    borderBottomColor: ON_SCRIM,
    borderStyle: 'dashed',
  },
  guideImage: {
    position: 'absolute',
    left: 0,
    opacity: 0.6,
  },
  guideLabel: {
    position: 'absolute',
    bottom: 4,
    alignSelf: 'center',
    backgroundColor: SCRIM,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  bottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    gap: 8,
    paddingTop: 12,
    paddingHorizontal: 16,
    backgroundColor: SCRIM,
  },
  status: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    columnGap: 12,
    rowGap: 4,
    minHeight: 24,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    alignSelf: 'stretch',
  },
  side: {
    flex: 1,
  },
  sideEnd: {
    alignItems: 'flex-end',
  },
  tick: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  startContent: { minHeight: 56, paddingHorizontal: 12 },
});
