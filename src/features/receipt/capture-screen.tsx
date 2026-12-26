import { CameraView, useCameraPermissions, type CameraCapturedPicture, type CameraPictureOptions } from 'expo-camera';
import { useIsFocused, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Image, Linking, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Button, Chip, Icon, IconButton, Text, ThemeProvider } from 'react-native-paper';
import { FadeIn, FadeOut, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MotionView } from '@/components/motion-view';
import { SkeletonBlock, SkeletonGroup } from '@/components/skeleton';
import { StateView } from '@/components/state-view';
import { createShutter, type CaptureFailure, type Shutter } from '@/domain/receipt/camera-shutter';
import {
  INITIAL_LIGHT,
  addLightSample,
  choosePictureSize,
  isMovingTooFast,
  isSteady,
  nextShownHint,
  shouldSuggestLight,
  showHint,
  type LightState,
  type ShownHint,
} from '@/domain/receipt/live-capture';
import { MAX_RECEIPT_PARTS } from '@/domain/receipt/receipt-input';
import type { ScanHint, ScanSessionState } from '@/domain/receipt/scan-session';
import { formatCount } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { useReceiptServices } from '@/services/use-services';
import { useReceiptScanStore } from '@/stores/receipt-scan-store';
import { withAlpha } from '@/theme/color';
import { darkTheme } from '@/theme/theme';

import { announce, confirm, tick, warn, watchMotion, type MotionWatch } from './feedback';
import { ScanRibbon } from './scan-ribbon';
import { useScanFlow } from './use-scan-flow';

interface CapturedPhoto {
  readonly uri: string;
  readonly width: number;
  readonly height: number;
}

type CaptureMode = 'live' | 'manual';
type CameraShutter = Shutter<CameraCapturedPicture, CameraPictureOptions>;
type LivePhase = 'scanning' | 'paused' | 'found' | 'finishing';
type HintTone = 'normal' | 'warning' | 'success';

/** Share of the preview that shows the end of the previous photo as a guide. */
const OVERLAP_GUIDE = 0.2;
/** A short breath between frames, so the camera and the screen keep up. */
const LOOP_YIELD_MS = 60;
/** Waiting longer than this for a steady moment takes the frame anyway. */
const MAX_STEADY_WAIT_MS = 1200;
const STEADY_POLL_MS = 40;
/** After the total is found, the review opens this long later unless the user keeps scanning. */
const AUTO_OPEN_MS = 600;
const LIVE_QUALITY = 0.7;
/** Time for a camera that just became ready, or came back to the front, to run. */
const RESUME_MS = 300;
/** iPhone offers the same named sizes on every model, so the size is known before the camera starts. */
const IOS_PICTURE_SIZE = '1920x1080';
const SCRIM = 'rgba(0, 0, 0, 0.55)';
const ON_SCRIM = '#FFFFFF';
const AMBER = '#FFB020';
const CAP = '#FFE600';

const FAILURE_KEYS: Readonly<Record<CaptureFailure, TranslationKey>> = {
  busy: 'capture.failed.busy',
  not_ready: 'capture.failed.not_ready',
  timeout: 'capture.failed.timeout',
  capture: 'capture.failed.capture',
  save: 'capture.failed.save',
  closed: 'capture.failed.not_ready',
  unknown: 'capture.failed.unknown',
};

const HINT_KEYS: Readonly<Record<ScanHint, TranslationKey>> = {
  start_at_top: 'capture.live.hint.start_at_top',
  move_down: 'capture.live.hint.move_down',
  go_back_up: 'capture.live.hint.go_back_up',
  hold_steady: 'capture.live.hint.hold_steady',
  ready: 'capture.live.hint.ready',
  full: 'capture.live.hint.full',
};

const HINT_ICONS: Readonly<Record<ScanHint, string>> = {
  start_at_top: 'arrow-collapse-up',
  move_down: 'arrow-down-bold',
  go_back_up: 'arrow-up-bold',
  hold_steady: 'hand-back-right',
  ready: 'check-circle',
  full: 'alert-circle',
};

const HINT_TONES: Readonly<Record<ScanHint, HintTone>> = {
  start_at_top: 'normal',
  move_down: 'normal',
  go_back_up: 'warning',
  hold_steady: 'normal',
  ready: 'success',
  full: 'warning',
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** EXIF BrightnessValue when the camera reports it (APEX units), else null. */
function brightnessOf(exif: unknown): number | null {
  if (typeof exif !== 'object' || exif === null) return null;
  const value = (exif as Record<string, unknown>).BrightnessValue;
  const number = typeof value === 'string' ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : null;
}

/**
 * Camera for receipts. Where text can be read on the device, scanning starts as soon as the
 * camera is ready: the user points at the top of the receipt and moves the phone down. Otherwise,
 * or on request, the user takes the photos by hand, each beginning with the last lines of the one before.
 */
export function ReceiptCaptureScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const flow = useScanFlow();
  const { ocrAvailable, images } = useReceiptServices();
  const focused = useIsFocused();
  const [permission, requestPermission] = useCameraPermissions();
  const asked = useRef(false);
  const cameraRef = useRef<CameraView>(null);
  const [mode, setMode] = useState<CaptureMode>(ocrAvailable ? 'live' : 'manual');
  const [cameraReady, setCameraReady] = useState(false);
  // Changing the size makes a running camera start over, and a photo being taken then is lost.
  const [pictureSize, setPictureSize] = useState<string | undefined>(Platform.OS === 'ios' ? IOS_PICTURE_SIZE : undefined);
  const [cameraKey, setCameraKey] = useState(0);
  const [shutter] = useState<CameraShutter>(() =>
    createShutter({
      restart: () => {
        setCameraReady(false);
        setCameraKey((key) => key + 1);
      },
      discard: (photo) => void images.discard([photo.uri]),
    }),
  );
  const [torch, setTorch] = useState(false);
  const [mountFailed, setMountFailed] = useState(false);
  const [notice, setNotice] = useState<TranslationKey | null>(null);

  // Leaving the camera without a scan drops the entry this scan was for (D-94).
  useEffect(
    () => () => {
      const store = useReceiptScanStore.getState();
      if (store.phase === 'idle') store.setTarget(null);
    },
    [],
  );

  useEffect(() => {
    // The user reached this screen by choosing to scan, so this is the point of use.
    if (permission && !permission.granted && permission.canAskAgain && !asked.current) {
      asked.current = true;
      void requestPermission();
    }
  }, [permission, requestPermission]);

  useEffect(() => () => shutter.close(), [shutter]);

  const attachCamera = useCallback(
    (view: CameraView | null) => {
      cameraRef.current = view;
      shutter.attach(view);
    },
    [shutter],
  );

  // The camera stops while another screen is in front, and needs a moment to run again.
  useEffect(() => {
    if (!focused) {
      shutter.setReady(false);
      return;
    }
    if (!cameraReady) return;
    const timer = setTimeout(() => shutter.setReady(true), RESUME_MS);
    return () => clearTimeout(timer);
  }, [focused, cameraReady, shutter]);

  const onCameraReady = () => {
    const markReady = () => setCameraReady(true);
    if (pictureSize !== undefined) {
      markReady();
      return;
    }
    // A full-size photo takes longer to take, shrink and read than the text needs. The size is
    // set before the first photo is allowed.
    void (cameraRef.current?.getAvailablePictureSizesAsync() ?? Promise.resolve([]))
      .then((sizes) => setPictureSize(choosePictureSize(sizes) ?? undefined))
      .catch(() => undefined)
      .then(markReady);
  };

  const chooseFromGallery = async () => {
    setNotice(null);
    const result = await flow.pickFromGallery('camera');
    if (result === 'error') setNotice('scan.gallery.error');
  };

  const fallbackActions = (primary: ReactNode) => (
    <View style={styles.stateActions}>
      {primary}
      <Button mode="contained-tonal" icon="image-multiple" onPress={chooseFromGallery}>
        {t('capture.permission.gallery')}
      </Button>
      <Button mode="text" onPress={() => router.back()}>
        {t('common.cancel')}
      </Button>
    </View>
  );

  if (!permission) {
    return <CameraSkeleton label={t('capture.starting')} />;
  }

  if (!permission.granted) {
    return (
      <StateView
        icon="camera-off"
        testID="capture-permission"
        title={t('capture.permission.title')}
        body={t(notice ?? 'capture.permission.body')}
        action={fallbackActions(
          permission.canAskAgain ? (
            <Button mode="contained" onPress={() => void requestPermission()}>
              {t('capture.permission.allow')}
            </Button>
          ) : (
            <Button mode="contained" onPress={() => void Linking.openSettings()}>
              {t('capture.permission.settings')}
            </Button>
          ),
        )}
      />
    );
  }

  if (mountFailed) {
    return (
      <StateView
        tone="error"
        icon="camera-off"
        title={t('capture.error')}
        body={notice ? t(notice) : undefined}
        action={fallbackActions(null)}
      />
    );
  }

  const camera: CameraState = {
    ready: cameraReady,
    torch,
    onToggleTorch: () => setTorch((value) => !value),
    onTorchOn: () => setTorch(true),
  };

  return (
    <View style={styles.screen} testID="capture-screen">
      <CameraView
        key={cameraKey}
        ref={attachCamera}
        style={StyleSheet.absoluteFill}
        facing="back"
        mode="picture"
        active={focused}
        enableTorch={torch}
        animateShutter={mode === 'manual'}
        {...(pictureSize ? { pictureSize } : {})}
        onCameraReady={onCameraReady}
        onMountError={() => setMountFailed(true)}
      />
      {mode === 'live' ? (
        <LiveCapture shutter={shutter} camera={camera} onManual={() => setMode('manual')} />
      ) : (
        <ManualCapture shutter={shutter} camera={camera} onAuto={ocrAvailable ? () => setMode('live') : null} />
      )}
    </View>
  );
}

interface CameraState {
  readonly ready: boolean;
  readonly torch: boolean;
  readonly onToggleTorch: () => void;
  readonly onTorchOn: () => void;
}

interface CameraChromeProps {
  readonly camera: CameraState;
  readonly hint: string;
  readonly hintIcon: string;
  readonly hintTone: HintTone;
  readonly overlay?: ReactNode;
  readonly children: ReactNode;
}

/**
 * The camera screen before the camera is ready (docs/ui-rules.md §7): a dark frame with the
 * viewfinder and the shutter where they will be, not a spinner on a light page.
 */
function CameraSkeleton({ label }: { label: string }) {
  const insets = useSafeAreaInsets();
  const block = withAlpha(ON_SCRIM, 0.16);
  return (
    <View style={[styles.skeletonCamera, { backgroundColor: darkTheme.colors.scrim, paddingTop: insets.top + 64, paddingBottom: insets.bottom + 32 }]} testID="capture-starting">
      <SkeletonGroup label={label} style={styles.skeletonFill}>
        <View style={styles.skeletonInner}>
          <View style={[styles.skeletonFrame, { borderColor: block }]} />
          <SkeletonBlock width={72} height={72} radius={36} color={block} />
        </View>
      </SkeletonGroup>
    </View>
  );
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
      {overlay}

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

interface LiveCaptureProps {
  readonly shutter: CameraShutter;
  readonly camera: CameraState;
  readonly onManual: () => void;
}

function LiveCapture({ shutter, camera, onManual }: LiveCaptureProps) {
  const { t, language } = useTranslation();
  const focused = useIsFocused();
  const { height: screenHeight } = useWindowDimensions();
  const { review } = useScanFlow();
  const { scanner, images } = useReceiptServices();
  const [scan] = useState(() => scanner.startLive(images));
  const handedOver = useRef(false);
  const keepScanning = useRef(false);
  const [kept, setKept] = useState(false);
  const motion = useRef<MotionWatch | null>(null);
  const [session, setSession] = useState<ScanSessionState>(scan.session);
  // Scanning starts by itself: the first readable frame is the top of the receipt.
  const [phase, setPhase] = useState<LivePhase>('scanning');
  const [shown, setShown] = useState<ShownHint>(() => showHint('start_at_top', Date.now()));
  const [light, setLight] = useState<LightState>(INITIAL_LIGHT);
  const [tooFast, setTooFast] = useState(false);
  const [missKey, setMissKey] = useState(0);
  const [problem, setProblem] = useState<TranslationKey | null>(null);
  const [failure, setFailure] = useState<CaptureFailure>('unknown');

  useEffect(
    () => () => {
      if (!handedOver.current) void scan.abandon();
    },
    [scan],
  );

  const finish = useCallback(async () => {
    if (handedOver.current) return;
    handedOver.current = true;
    setPhase('finishing');
    review(await scan.finish());
  }, [review, scan]);

  // The gyroscope runs only while frames are being taken.
  useEffect(() => {
    if (phase !== 'scanning' || !focused) return;
    const watch = watchMotion();
    motion.current = watch;
    return () => {
      watch.stop();
      motion.current = null;
      setTooFast(false);
    };
  }, [phase, focused]);

  useEffect(() => {
    if (phase !== 'scanning' || !focused) return;
    let cancelled = false;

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
        await waitUntilSteady();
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
        const step = await scan.add(picture.uri);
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
          } else if (next.verdict === 'gap') {
            setMissKey((key) => key + 1);
            if (next.hint === 'go_back_up') {
              warn();
              announce(t('capture.live.hint.go_back_up'));
            }
          }
        }
        if (next.hint === 'ready' && !keepScanning.current) {
          confirm();
          announce(t('capture.live.announce.found'), true);
          setPhase('found');
          return;
        }
        await wait(LOOP_YIELD_MS);
      }
    };

    void loop();
    return () => {
      cancelled = true;
    };
  }, [phase, focused, images, scan, shutter, t]);

  // A short "got it" moment before the review slides in; Keep scanning cancels it.
  useEffect(() => {
    if (phase !== 'found') return;
    const timer = setTimeout(() => void finish(), AUTO_OPEN_MS);
    return () => clearTimeout(timer);
  }, [phase, finish]);

  const continueAnyway = async () => {
    const next = await scan.continuePastGap();
    setSession(next);
    setShown((current) => nextShownHint(current, next.hint, Date.now()));
    if (next.hint === 'ready' && !keepScanning.current) setPhase('found');
  };

  const keepGoing = () => {
    keepScanning.current = true;
    setKept(true);
    setShown(showHint('move_down', Date.now()));
    setPhase('scanning');
  };

  const max = formatCount(MAX_RECEIPT_PARTS, language);
  const started = session.rows.length > 0;
  const finishing = phase === 'finishing';
  const calm = shown.shown === 'move_down' || shown.shown === 'hold_steady';
  const hintKey: TranslationKey =
    phase === 'paused'
      ? (problem ?? 'capture.live.paused')
      : phase === 'found'
        ? 'capture.live.hint.ready'
        : finishing
          ? 'capture.live.finishing'
          : tooFast && calm
            ? 'capture.live.hint.too_fast'
            : kept && shown.shown === 'ready'
              ? 'capture.live.hint.ready_kept'
              : HINT_KEYS[shown.shown];
  const hintIcon =
    phase === 'paused' ? 'pause-circle' : phase === 'found' || finishing ? 'check-circle' : tooFast && calm ? 'speedometer-slow' : HINT_ICONS[shown.shown];
  const hintTone: HintTone =
    phase === 'found' || finishing
      ? 'success'
      : phase === 'scanning'
        ? HINT_TONES[shown.shown]
        : problem && phase === 'paused'
          ? 'warning'
          : 'normal';
  const canContinue = phase === 'scanning' && session.hint === 'go_back_up' && session.pending !== null;
  const suggestLight = phase === 'scanning' && shouldSuggestLight(light, camera.torch);

  const toggle = () => {
    setProblem(null);
    setPhase((current) => (current === 'scanning' ? 'paused' : 'scanning'));
  };

  const ribbonHeight = Math.round(screenHeight * 0.42);
  const ribbon = (
    <View style={[styles.ribbon, { top: Math.round(screenHeight * 0.26) }]} pointerEvents="none">
      <ScanRibbon
        height={ribbonHeight}
        rowCount={session.rows.length}
        gapRows={session.gapRows}
        totalFound={session.progress.totalFound}
        missKey={missKey}
        colors={{ track: 'rgba(255, 255, 255, 0.25)', fill: ON_SCRIM, gap: AMBER, cap: CAP }}
      />
    </View>
  );

  return (
    <CameraChrome camera={camera} hint={t(hintKey, { max, reason: t(FAILURE_KEYS[failure]) })} hintIcon={hintIcon} hintTone={hintTone} overlay={ribbon}>
      <View style={styles.status}>
        {finishing ? (
          <SkeletonGroup label={t('capture.live.finishing')}>
            <SkeletonBlock width={10} height={10} radius={5} color={ON_SCRIM} />
          </SkeletonGroup>
        ) : null}
        {started ? (
          <>
            <Text variant="labelLarge" style={styles.onScrim} testID="capture-live-progress">
              {t('capture.live.items', { items: formatCount(session.progress.itemCount, language) })}
            </Text>
            <Text variant="labelLarge" style={styles.onScrim} testID="capture-live-total">
              {t(session.progress.totalFound ? 'capture.live.total.found' : 'capture.live.total.missing')}
            </Text>
          </>
        ) : null}
      </View>

      {suggestLight ? (
        <MotionView entering={FadeIn.reduceMotion(ReduceMotion.System)} exiting={FadeOut.reduceMotion(ReduceMotion.System)}>
          <Chip icon="flashlight" testID="capture-light" onPress={camera.onTorchOn}>
            {t('capture.live.light')}
          </Chip>
        </MotionView>
      ) : null}

      {canContinue ? (
        <Button mode="contained-tonal" icon="debug-step-over" testID="capture-continue" onPress={continueAnyway}>
          {t('capture.live.continue')}
        </Button>
      ) : null}

      {phase === 'found' ? (
        <Button mode="contained-tonal" icon="arrow-down" testID="capture-keep-scanning" onPress={keepGoing}>
          {t('capture.live.keep')}
        </Button>
      ) : null}

      <View style={styles.controls}>
        <View style={styles.side} />
        <IconButton
          icon={phase === 'paused' ? 'play' : 'pause'}
          size={44}
          mode="contained"
          containerColor={darkTheme.colors.primary}
          iconColor={darkTheme.colors.onPrimary}
          disabled={finishing || phase === 'found'}
          accessibilityLabel={t(phase === 'paused' ? 'capture.live.resume' : 'capture.live.pause')}
          testID="capture-pause"
          onPress={toggle}
        />
        <View style={[styles.side, styles.sideEnd]}>
          <Button mode="contained" disabled={!started || finishing} testID="capture-done" onPress={() => void finish()}>
            {t('capture.done')}
          </Button>
        </View>
      </View>

      {!started && phase === 'scanning' ? (
        <Button mode="text" icon="camera" textColor={ON_SCRIM} testID="capture-mode-manual" onPress={onManual}>
          {t('capture.mode.manual')}
        </Button>
      ) : null}
    </CameraChrome>
  );
}

interface ManualCaptureProps {
  readonly shutter: CameraShutter;
  readonly camera: CameraState;
  readonly onAuto: (() => void) | null;
}

function ManualCapture({ shutter, camera, onAuto }: ManualCaptureProps) {
  const { t, language } = useTranslation();
  const insets = useSafeAreaInsets();
  const { width: previewWidth, height: previewHeight } = useWindowDimensions();
  const flow = useScanFlow();
  const { images } = useReceiptServices();

  const ready = camera.ready;
  const handedOver = useRef(false);
  const photosRef = useRef<readonly CapturedPhoto[]>([]);
  const [photos, setPhotos] = useState<readonly CapturedPhoto[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<TranslationKey | null>(null);
  const [failure, setFailure] = useState<CaptureFailure>('unknown');
  const gone = useRef(false);

  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);

  useEffect(
    () => () => {
      gone.current = true;
      // Leaving without scanning: the photos taken so far are not kept.
      if (!handedOver.current) void images.discard(photosRef.current.map((photo) => photo.uri));
    },
    [images],
  );

  const max = formatCount(MAX_RECEIPT_PARTS, language);
  const full = photos.length >= MAX_RECEIPT_PARTS;
  const previous = photos[photos.length - 1];

  const takePhoto = async () => {
    if (!ready || busy || full) return;
    setBusy(true);
    setMessage(null);
    const taken = await shutter.take({ quality: 0.9, shutterSound: false }, () => !gone.current);
    if (gone.current) {
      if (taken.ok) void images.discard([taken.photo.uri]);
      return;
    }
    setBusy(false);
    if (!taken.ok) {
      setFailure(taken.reason);
      setMessage('capture.failed');
      return;
    }
    const { uri, width, height } = taken.photo;
    const next = [...photosRef.current, { uri, width, height }];
    photosRef.current = next;
    setPhotos(next);
    if (next.length >= MAX_RECEIPT_PARTS) setMessage('capture.full');
  };

  const removeLast = () => {
    const last = photosRef.current[photosRef.current.length - 1];
    if (!last) return;
    setPhotos(photosRef.current.slice(0, -1));
    setMessage(null);
    void images.discard([last.uri]);
  };

  const finish = () => {
    if (photos.length === 0 || busy) return;
    handedOver.current = true;
    flow.start(
      photos.map((photo) => photo.uri),
      { reorder: false, from: 'camera' },
    );
  };

  const guideHeight = Math.round(previewHeight * OVERLAP_GUIDE);
  const overlay = previous ? (
    <View style={[styles.guide, { top: insets.top + 56, height: guideHeight }]} pointerEvents="none">
      <Image
        source={{ uri: previous.uri }}
        accessibilityIgnoresInvertColors
        style={[styles.guideImage, { width: previewWidth, height: (previewWidth * previous.height) / Math.max(1, previous.width) }]}
      />
      <View style={styles.guideLabel}>
        <Text variant="labelMedium" style={styles.onScrim}>
          {t('capture.overlap')}
        </Text>
      </View>
    </View>
  ) : null;

  return (
    <CameraChrome
      camera={camera}
      hint={t(photos.length === 0 ? 'capture.hint.first' : 'capture.hint.next')}
      hintIcon={photos.length === 0 ? 'arrow-collapse-up' : 'arrow-down-bold'}
      hintTone="normal"
      overlay={overlay}>
      <Text variant="labelLarge" style={styles.onScrim} accessibilityLiveRegion="polite" testID="capture-count">
        {message ? t(message, { max, reason: t(FAILURE_KEYS[failure]) }) : t('capture.count', { n: formatCount(photos.length, language), max })}
      </Text>
      <View style={styles.controls}>
        <IconButton
          hitSlop={8}
          icon="undo"
          size={28}
          iconColor={ON_SCRIM}
          disabled={photos.length === 0 || busy}
          accessibilityLabel={t('capture.undo')}
          testID="capture-undo"
          onPress={removeLast}
        />
        <IconButton
          icon="camera-iris"
          size={44}
          mode="contained"
          containerColor={darkTheme.colors.primary}
          iconColor={darkTheme.colors.onPrimary}
          disabled={!ready || busy || full}
          loading={busy}
          accessibilityLabel={t('capture.shutter')}
          testID="capture-shutter"
          onPress={takePhoto}
        />
        <Button mode="contained" disabled={photos.length === 0 || busy} testID="capture-done" onPress={finish}>
          {t('capture.done')}
        </Button>
      </View>
      {onAuto && photos.length === 0 ? (
        <Button mode="text" icon="camera-burst" textColor={ON_SCRIM} testID="capture-mode-auto" onPress={onAuto}>
          {t('capture.mode.auto')}
        </Button>
      ) : null}
    </CameraChrome>
  );
}

const styles = StyleSheet.create({
  skeletonCamera: { flex: 1, paddingHorizontal: 24 },
  skeletonFill: { flex: 1 },
  skeletonInner: { flex: 1, alignItems: 'center', justifyContent: 'space-between', gap: 32 },
  skeletonFrame: { flex: 1, alignSelf: 'stretch', borderWidth: 2, borderRadius: 24, borderStyle: 'dashed' },
  screen: {
    flex: 1,
    backgroundColor: '#000000',
  },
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
  ribbon: {
    position: 'absolute',
    right: 14,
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
    bottom: 0,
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
  stateActions: {
    gap: 8,
    alignItems: 'stretch',
  },
});
