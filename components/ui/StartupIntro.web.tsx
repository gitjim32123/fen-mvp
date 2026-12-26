import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { INTRO_POSTER_URL, INTRO_VIDEO_URL } from './introMedia';

const PLAYBACK_TIMEOUT_MS = 4000;
const INTRO_LIMIT_MS = 17000;

export function StartupIntro({ children }: { children: ReactNode }) {
  const video = useRef<HTMLVideoElement>(null);
  const playbackTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hasPlayed = useRef(false);
  const [active, setActive] = useState(true);
  const [started, setStarted] = useState(false);

  const finish = useCallback(() => {
    clearTimeout(playbackTimer.current);
    video.current?.pause();
    setActive(false);
  }, []);

  const waitForPlayback = useCallback(() => {
    clearTimeout(playbackTimer.current);
    playbackTimer.current = setTimeout(finish, PLAYBACK_TIMEOUT_MS);
  }, [finish]);

  const markPlaying = useCallback(() => {
    clearTimeout(playbackTimer.current);
    hasPlayed.current = true;
    setStarted(true);
  }, []);

  function playFromTap() {
    const player = video.current;
    if (!player) return;
    waitForPlayback();
    if (!player.hasAttribute('src')) player.src = INTRO_VIDEO_URL;
    player.play().catch(() => {});
  }

  useEffect(() => {
    if (!active) return;
    const player = video.current;
    if (!player) {
      finish();
      return;
    }

    waitForPlayback();
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      player.src = INTRO_VIDEO_URL;
      player.play().catch(() => {});
    }
    const deadline = setTimeout(finish, INTRO_LIMIT_MS);
    return () => {
      clearTimeout(deadline);
      clearTimeout(playbackTimer.current);
    };
  }, [active, finish, waitForPlayback]);

  return (
    <>
      <div inert={active} style={{ display: 'flex', flex: 1, flexDirection: 'column', minHeight: 0 }}>
        {children}
      </div>
      {active ? (
        <div role="dialog" aria-modal="true" aria-label="FEN introduction" style={overlayStyle}>
          <video
            ref={video}
            aria-hidden="true"
            poster={INTRO_POSTER_URL}
            autoPlay
            muted
            playsInline
            onPlaying={markPlaying}
            onWaiting={() => { if (hasPlayed.current) waitForPlayback(); }}
            onEnded={finish}
            onError={() => { if (hasPlayed.current) finish(); }}
            style={mediaStyle}
          />
          {!started ? <img src={INTRO_POSTER_URL} alt="" style={mediaStyle} /> : null}
          <div style={actionsStyle}>
            {!started ? (
              <button type="button" onClick={playFromTap} style={buttonStyle}>Play intro</button>
            ) : null}
            <button type="button" onClick={finish} style={buttonStyle}>Continue</button>
          </div>
        </div>
      ) : null}
    </>
  );
}

const overlayStyle: CSSProperties = {
  position: 'fixed', inset: 0, zIndex: 1000, isolation: 'isolate', backgroundColor: '#17112a',
};
const mediaStyle: CSSProperties = {
  position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', pointerEvents: 'none',
};
const actionsStyle: CSSProperties = {
  position: 'absolute', insetInline: 0, bottom: 'calc(18px + env(safe-area-inset-bottom, 0px))',
  display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 10, paddingInline: 12,
};
const buttonStyle: CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 44, paddingInline: 16,
  border: '1px solid #a5a0b1', borderRadius: 8, backgroundColor: '#1f1932', color: '#fff',
  font: '600 15px system-ui, sans-serif', cursor: 'pointer',
};
