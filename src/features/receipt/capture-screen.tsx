import { CameraView, useCameraPermissions } from 'expo-camera';
import { useIsFocused, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Linking, Platform, StyleSheet, View } from 'react-native';
import { Button } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SkeletonBlock, SkeletonGroup } from '@/components/skeleton';
import { StateView } from '@/components/state-view';
import { createShutter } from '@/domain/receipt/camera-shutter';
import { choosePictureSize } from '@/domain/receipt/live-capture';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { useReceiptServices } from '@/services/use-services';
import { useReceiptScanStore } from '@/stores/receipt-scan-store';
import { withAlpha } from '@/theme/color';
import { darkTheme } from '@/theme/theme';

import { ScanCapture, type CameraShutter, type CameraState, type CaptureMode } from './scan-capture';
import { useScanFlow } from './use-scan-flow';

/** Time for a camera that just became ready, or came back to the front, to run. */
const RESUME_MS = 300;
/** iPhone offers the same named sizes on every model, so the size is known before the camera starts. */
const IOS_PICTURE_SIZE = '1920x1080';
const ON_SCRIM = '#FFFFFF';

/** Owns the one camera view, its permission and its failures; `ScanCapture` does the scanning. */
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
      <ScanCapture shutter={shutter} camera={camera} mode={mode} onMode={ocrAvailable ? setMode : null} />
    </View>
  );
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

const styles = StyleSheet.create({
  skeletonCamera: { flex: 1, paddingHorizontal: 24 },
  skeletonFill: { flex: 1 },
  skeletonInner: { flex: 1, alignItems: 'center', justifyContent: 'space-between', gap: 32 },
  skeletonFrame: { flex: 1, alignSelf: 'stretch', borderWidth: 2, borderRadius: 24, borderStyle: 'dashed' },
  screen: {
    flex: 1,
    backgroundColor: '#000000',
  },
  stateActions: {
    gap: 8,
    alignItems: 'stretch',
  },
});
