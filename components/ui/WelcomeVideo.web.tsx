import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from './ThemeProvider';
import { INTRO_POSTER_URL, INTRO_VIDEO_URL } from './introMedia';

export function WelcomeVideo() {
  const theme = useTheme();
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
    player.src = INTRO_VIDEO_URL;
    player.play().catch(() => {});
  }

  return (
    <View style={styles.section}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={[styles.button, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}
        onPress={toggleVideo}
      >
        <Text style={[styles.buttonText, { color: theme.colors.text }]}>
          {open ? 'Hide the FEN intro' : 'Watch the FEN intro'}
        </Text>
      </Pressable>
      <div hidden={!open} style={{ textAlign: 'center' }}>
        {failed ? (
          <Text accessibilityLiveRegion="polite" style={{ color: theme.colors.muted }}>The intro could not play. You can still use FEN below.</Text>
        ) : null}
        <video
          ref={video}
          aria-label="FEN intro video"
          poster={open ? INTRO_POSTER_URL : undefined}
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
