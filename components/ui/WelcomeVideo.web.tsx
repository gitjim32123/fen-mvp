import { Ionicons } from '@expo/vector-icons';
import { useId, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from './ThemeProvider';

const VIDEO_URL = '/media/fen-intro-v1.mp4';
const POSTER_URL = '/media/fen-intro-v1.jpg';

export function WelcomeVideo() {
  const theme = useTheme();
  const videoId = useId();
  const video = useRef<HTMLVideoElement>(null);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);

  function toggleVideo() {
    const player = video.current;
    if (!player) return;
    if (open) {
      player.pause();
      player.removeAttribute('src');
      player.load();
      setOpen(false);
      return;
    }

    setFailed(false);
    setOpen(true);
    // Set the source and start playback from the tap, before the browser loses user activation.
    player.src = VIDEO_URL;
    player.play().catch(() => {});
  }

  return (
    <View style={styles.section}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        aria-controls={videoId}
        style={[styles.button, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}
        onPress={toggleVideo}
      >
        <Ionicons name={open ? 'chevron-up' : 'play-circle-outline'} size={20} color={theme.colors.accent} />
        <Text style={[styles.buttonText, { color: theme.colors.text }]}>
          {open ? 'Hide the FEN intro' : 'Watch the FEN intro'}
        </Text>
      </Pressable>
      <div id={videoId} hidden={!open} style={{ textAlign: 'center' }}>
        {failed ? (
          <Text accessibilityLiveRegion="polite" style={{ color: theme.colors.muted }}>The intro could not play. You can still use FEN below.</Text>
        ) : null}
        <video
          ref={video}
          aria-label="FEN intro video"
          poster={open ? POSTER_URL : undefined}
          preload="none"
          controls
          playsInline
          onError={() => setFailed(true)}
          style={{ display: failed ? 'none' : 'block', width: 'min(100%, 216px)', aspectRatio: '9 / 16', objectFit: 'contain', margin: '0 auto', borderRadius: 8 }}
        />
      </div>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { alignSelf: 'stretch', gap: 10 },
  button: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderRadius: 8 },
  buttonText: { flexShrink: 1, fontSize: 14, fontWeight: '700' },
});
