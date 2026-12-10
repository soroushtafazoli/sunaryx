import { useEffect, useState } from 'react';

export function useDayPlayback(maxHour: number, hoursPerSecond: number, restartThreshold = 0) {
  const [cursor, setCursor] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const hour = cursor === null ? null : Math.min(cursor, maxHour);
  const playing = running && hour !== null && hour < maxHour;

  useEffect(() => {
    if (!running) return;
    let previous: number | undefined;
    let frame = 0;
    const tick = (now: number) => {
      const advance = previous === undefined ? 0 : (now - previous) / 1000;
      previous = now;
      setCursor((position) => Math.min(maxHour, (position ?? 0) + advance * hoursPerSecond));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [running, maxHour, hoursPerSecond]);

  // Settle completion even if the observation window extends again after playback ends.
  if (running && hour !== null && hour >= maxHour) setRunning(false);

  const seek = (position: number | null) => {
    setRunning(false);
    setCursor(position === null ? null : Math.max(0, Math.min(position, maxHour)));
  };
  const toggle = () => {
    if (playing) setRunning(false);
    else if (maxHour > 0) {
      if (hour === null || hour >= maxHour - restartThreshold) setCursor(0);
      setRunning(true);
    }
  };

  return { hour, playing, seek, toggle };
}
