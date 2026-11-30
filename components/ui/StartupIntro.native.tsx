import { useEventListener } from 'expo';
import * as SplashScreen from 'expo-splash-screen';
import { useVideoPlayer, VideoView, type VideoViewProps } from 'expo-video';
import { useCallback, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from './ThemeProvider';

SplashScreen.preventAutoHideAsync().catch(() => {});

const INTRO_FALLBACK_MS = 30000;
const StyledVideoView = VideoView as ComponentType<VideoViewProps & { style?: typeof styles.video }>;

export function StartupIntro({ children }: { children: ReactNode }) {
  const [finished, setFinished] = useState(false);
  const onFinish = useCallback(() => setFinished(true), []);
  return finished ? <>{children}</> : <NativeIntro onFinish={onFinish} />;
}

function NativeIntro({ onFinish }: { onFinish: () => void }) {
  const theme = useTheme();
  const splashHidden = useRef(false);
  const finished = useRef(false);
  const hideSplash = useCallback(() => {
    if (splashHidden.current) return;
    splashHidden.current = true;
    SplashScreen.hideAsync().catch(() => {});
  }, []);
  const finishIntro = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    hideSplash();
    onFinish();
  }, [hideSplash, onFinish]);

  const player = useVideoPlayer(require('../../assets/images/fen_intro.mp4'), (p) => {
    p.loop = false;
    p.timeUpdateEventInterval = 0.25;
    p.play();
  });

  useEffect(() => {
    const timer = setTimeout(finishIntro, INTRO_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [finishIntro]);

  useEventListener(player, 'statusChange', ({ status }) => {
    if (status === 'readyToPlay') {
      hideSplash();
      if (!finished.current) player.play();
    } else if (status === 'error') {
      finishIntro();
    }
  });
  useEventListener(player, 'playToEnd', finishIntro);
  useEventListener(player, 'timeUpdate', ({ currentTime }) => {
    const duration = player.duration ?? 0;
    if (duration > 0 && currentTime >= duration - 0.1) finishIntro();
  });

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.bgDeep }]}>
      <StyledVideoView
        style={styles.video}
        player={player}
        contentFit="contain"
        nativeControls={false}
        fullscreenOptions={{ enable: false }}
        allowsPictureInPicture={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  video: { width: '100%', height: '100%' },
});
