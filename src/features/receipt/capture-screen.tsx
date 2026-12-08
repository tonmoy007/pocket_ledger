import { CameraView, useCameraPermissions } from 'expo-camera';
import { useIsFocused, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Image, Linking, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Button, IconButton, Text, ThemeProvider } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { StateView } from '@/components/state-view';
import { MAX_RECEIPT_PARTS } from '@/domain/receipt/receipt-input';
import { formatCount } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { useReceiptServices } from '@/services/use-services';
import { darkTheme } from '@/theme/theme';

import { useScanFlow } from './use-scan-flow';

interface CapturedPhoto {
  readonly uri: string;
  readonly width: number;
  readonly height: number;
}

/** Share of the preview that shows the end of the previous photo as a guide. */
const OVERLAP_GUIDE = 0.2;
const SCRIM = 'rgba(0, 0, 0, 0.55)';
const ON_SCRIM = '#FFFFFF';

/**
 * Camera for receipts. A long receipt is taken as several photos from top to bottom;
 * each new photo starts with the last lines of the one before so the parts can be joined.
 */
export function ReceiptCaptureScreen() {
  const { t, language } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const { width: previewWidth, height: previewHeight } = useWindowDimensions();
  const flow = useScanFlow();
  const { images } = useReceiptServices();
  const [permission, requestPermission] = useCameraPermissions();

  const camera = useRef<CameraView>(null);
  const asked = useRef(false);
  const handedOver = useRef(false);
  const photosRef = useRef<readonly CapturedPhoto[]>([]);
  const [photos, setPhotos] = useState<readonly CapturedPhoto[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [torch, setTorch] = useState(false);
  const [mountFailed, setMountFailed] = useState(false);
  const [message, setMessage] = useState<TranslationKey | null>(null);

  useEffect(() => {
    // The user reached this screen by choosing to scan, so this is the point of use.
    if (permission && !permission.granted && permission.canAskAgain && !asked.current) {
      asked.current = true;
      void requestPermission();
    }
  }, [permission, requestPermission]);

  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);

  useEffect(
    () => () => {
      // Leaving without scanning: the photos taken so far are not kept.
      if (!handedOver.current) void images.discard(photosRef.current.map((photo) => photo.uri));
    },
    [images],
  );

  const max = formatCount(MAX_RECEIPT_PARTS, language);
  const full = photos.length >= MAX_RECEIPT_PARTS;
  const previous = photos[photos.length - 1];

  const takePhoto = async () => {
    if (!camera.current || !ready || busy || full) return;
    setBusy(true);
    setMessage(null);
    try {
      const picture = await camera.current.takePictureAsync({ quality: 0.9, shutterSound: false });
      const next = [...photosRef.current, { uri: picture.uri, width: picture.width, height: picture.height }];
      setPhotos(next);
      if (next.length >= MAX_RECEIPT_PARTS) setMessage('capture.full');
    } catch {
      setMessage('capture.failed');
    } finally {
      setBusy(false);
    }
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

  const chooseFromGallery = async () => {
    const result = await flow.pickFromGallery('camera');
    if (result === 'error') setMessage('scan.gallery.error');
  };

  if (!permission) {
    return <StateView loading title={t('capture.starting')} />;
  }

  if (!permission.granted) {
    return (
      <StateView
        icon="camera-off"
        testID="capture-permission"
        title={t('capture.permission.title')}
        body={t('capture.permission.body')}
        action={
          <View style={styles.permissionActions}>
            {permission.canAskAgain ? (
              <Button mode="contained" onPress={() => void requestPermission()}>
                {t('capture.permission.allow')}
              </Button>
            ) : (
              <Button mode="contained" onPress={() => void Linking.openSettings()}>
                {t('capture.permission.settings')}
              </Button>
            )}
            <Button mode="contained-tonal" icon="image-multiple" onPress={chooseFromGallery}>
              {t('capture.permission.gallery')}
            </Button>
            <Button mode="text" onPress={() => router.back()}>
              {t('common.cancel')}
            </Button>
          </View>
        }
      />
    );
  }

  if (mountFailed) {
    return (
      <StateView
        tone="error"
        icon="camera-off"
        title={t('capture.error')}
        action={
          <View style={styles.permissionActions}>
            <Button mode="contained-tonal" icon="image-multiple" onPress={chooseFromGallery}>
              {t('capture.permission.gallery')}
            </Button>
            <Button mode="text" onPress={() => router.back()}>
              {t('common.cancel')}
            </Button>
          </View>
        }
      />
    );
  }

  const guideHeight = Math.round(previewHeight * OVERLAP_GUIDE);

  return (
    <View style={styles.screen} testID="capture-screen">
      <CameraView
        ref={camera}
        style={StyleSheet.absoluteFill}
        facing="back"
        mode="picture"
        active={focused}
        enableTorch={torch}
        onCameraReady={() => setReady(true)}
        onMountError={() => setMountFailed(true)}
      />

      {previous ? (
        <View style={[styles.guide, { top: insets.top + 56, height: guideHeight }]} pointerEvents="none">
          <Image
            source={{ uri: previous.uri }}
            accessibilityIgnoresInvertColors
            style={[
              styles.guideImage,
              { width: previewWidth, height: (previewWidth * previous.height) / Math.max(1, previous.width) },
            ]}
          />
          <View style={styles.guideLabel}>
            <Text variant="labelMedium" style={styles.onScrim}>
              {t('capture.overlap')}
            </Text>
          </View>
        </View>
      ) : null}

      <View style={[styles.top, { paddingTop: insets.top }]}>
        <IconButton
          icon="close"
          iconColor={ON_SCRIM}
          containerColor={SCRIM}
          accessibilityLabel={t('common.close')}
          testID="capture-close"
          onPress={() => router.back()}
        />
        <View style={styles.hint}>
          <Text variant="labelLarge" style={styles.onScrim} testID="capture-hint">
            {t(photos.length === 0 ? 'capture.hint.first' : 'capture.hint.next')}
          </Text>
        </View>
        <IconButton
          icon={torch ? 'flashlight' : 'flashlight-off'}
          iconColor={ON_SCRIM}
          containerColor={SCRIM}
          accessibilityLabel={t(torch ? 'capture.torch.off' : 'capture.torch.on')}
          onPress={() => setTorch((value) => !value)}
        />
      </View>

      {/* The controls sit on the camera image, so they always use the dark palette. */}
      <ThemeProvider theme={darkTheme}>
        <View style={[styles.bottom, { paddingBottom: insets.bottom + 12 }]}>
          <Text variant="labelLarge" style={styles.onScrim} accessibilityLiveRegion="polite" testID="capture-count">
            {message ? t(message, { max }) : t('capture.count', { n: formatCount(photos.length, language), max })}
          </Text>
          <View style={styles.controls}>
            <IconButton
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
            <Button
              mode="contained"
              disabled={photos.length === 0 || busy}
              testID="capture-done"
              onPress={finish}>
              {t('capture.done')}
            </Button>
          </View>
        </View>
      </ThemeProvider>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#000000',
  },
  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  hint: {
    flex: 1,
    backgroundColor: SCRIM,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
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
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    alignSelf: 'stretch',
  },
  permissionActions: {
    gap: 8,
    alignItems: 'stretch',
  },
});
