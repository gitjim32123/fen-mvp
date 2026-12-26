// Start on focus. Schedule the next refresh only after the current one settles.
export function startFocusedRefresh(load: (initial: boolean) => Promise<void>, interval: number) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  async function refresh(initial: boolean) {
    try {
      await load(initial);
    } finally {
      if (!stopped) timer = setTimeout(() => void refresh(false), interval);
    }
  }
  void refresh(true);
  return () => {
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
  };
}
