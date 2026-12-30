import React, { useEffect, useRef, useState } from 'react';

export function useAnimatedNumber(target: number, duration = 900, decimals = 0): number {
  const [display, setDisplay] = useState(target);
  const fromRef = useRef(target);

  useEffect(() => {
    const start = fromRef.current;
    const diff = target - start;
    if (Math.abs(diff) < 0.001) {
      setDisplay(target);
      return;
    }

    let rafId = 0;
    const startedAt = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startedAt;
      const t = Math.min(1, elapsed / duration);
      // Ease-out quintic for crisp deceleration
      const eased = 1 - Math.pow(1 - t, 4);
      const next = start + diff * eased;
      setDisplay(next);
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        fromRef.current = target;
        setDisplay(target);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      fromRef.current = target;
    };
  }, [target, duration]);

  const factor = Math.pow(10, decimals);
  return Math.round(display * factor) / factor;
}

interface ComplianceRingProps {
  value: number; // 0..100
  size?: number;
  strokeWidth?: number;
}

export const ComplianceRing: React.FC<ComplianceRingProps> = ({
  value,
  size = 54,
  strokeWidth = 4.5,
}) => {
  const clamped = Math.max(0, Math.min(100, value));
  const animated = useAnimatedNumber(clamped, 1100, 0);
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (animated / 100) * circumference;

  const tone =
    clamped >= 80
      ? { stroke: '#34D399', text: 'text-emerald-300' }
      : clamped >= 45
        ? { stroke: '#22D3EE', text: 'text-cyan-300' }
        : { stroke: '#F59E0B', text: 'text-amber-300' };

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(148, 163, 184, 0.14)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={tone.stroke}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: 'stroke 0.3s ease' }}
        />
      </svg>
      <span className={`absolute text-[11px] font-mono font-bold tabular-nums ${tone.text}`}>
        {animated}%
      </span>
    </div>
  );
};
