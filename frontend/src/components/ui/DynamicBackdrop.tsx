import React, { useEffect, useRef } from 'react';

interface Props {
  variant?: 'workspace' | 'auth';
}

/**
 * Interactive atmospheric backdrop + subtle glass sheen tracker:
 * - Follows pointer with smooth spring inertia (lerp in rAF)
 * - Reacts to vertical scroll with multi-layer parallax and gentle hue drift
 * - Reveals a crisp technical grid around the pointer
 * - Updates local pointer coordinates on the hovered `.panel` for subtle specular glass sheen
 * - Automatically pauses its rAF loop when idle (0% CPU at rest)
 */
export const DynamicBackdrop: React.FC<Props> = ({ variant = 'workspace' }) => {
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

    let targetX = window.innerWidth * 0.62;
    let targetY = window.innerHeight * 0.28;
    let curX = targetX;
    let curY = targetY;

    let targetScroll = window.scrollY;
    let curScroll = targetScroll;

    let rafId: number | null = null;
    let lastHoveredPanel: HTMLElement | null = null;

    const applyStyles = () => {
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - vh);
      const scrollRatio = Math.min(1, Math.max(0, curScroll / maxScroll));
      const normX = curX / vw;
      const normY = curY / vh;

      const primaryHue = 192 + Math.sin(scrollRatio * Math.PI) * -18 + scrollRatio * 28;
      const secondaryHue = 228 - scrollRatio * 34;

      el.style.setProperty('--mx', `${curX.toFixed(1)}px`);
      el.style.setProperty('--my', `${curY.toFixed(1)}px`);
      el.style.setProperty('--nx', `${(normX * 100).toFixed(2)}%`);
      el.style.setProperty('--ny', `${(normY * 100).toFixed(2)}%`);
      el.style.setProperty('--scroll-px', `${curScroll.toFixed(1)}px`);
      el.style.setProperty('--scroll-ratio', scrollRatio.toFixed(4));
      el.style.setProperty('--parallax-slow', `${(-curScroll * 0.08).toFixed(1)}px`);
      el.style.setProperty('--parallax-mid', `${(-curScroll * 0.16).toFixed(1)}px`);
      el.style.setProperty('--drift-x', `${((normX - 0.5) * -28).toFixed(1)}px`);
      el.style.setProperty('--drift-y', `${((normY - 0.5) * -20).toFixed(1)}px`);
      el.style.setProperty('--hue-primary', primaryHue.toFixed(1));
      el.style.setProperty('--hue-secondary', secondaryHue.toFixed(1));
    };

    const tick = () => {
      const dx = targetX - curX;
      const dy = targetY - curY;
      const ds = targetScroll - curScroll;

      curX += dx * 0.055;
      curY += dy * 0.055;
      curScroll += ds * 0.08;

      applyStyles();

      if (Math.abs(dx) > 0.35 || Math.abs(dy) > 0.35 || Math.abs(ds) > 0.35) {
        rafId = requestAnimationFrame(tick);
      } else {
        curX = targetX;
        curY = targetY;
        curScroll = targetScroll;
        applyStyles();
        rafId = null;
      }
    };

    const schedule = () => {
      if (rafId === null) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      targetX = e.clientX;
      targetY = e.clientY;
      schedule();

      // Subtle specular glass reflection on the hovered .panel
      const targetEl = e.target instanceof HTMLElement ? e.target : null;
      const panel = targetEl?.closest('.panel') as HTMLElement | null;
      if (lastHoveredPanel && lastHoveredPanel !== panel) {
        lastHoveredPanel.style.setProperty('--sheen-opacity', '0');
      }
      if (panel) {
        const rect = panel.getBoundingClientRect();
        panel.style.setProperty('--px', `${(e.clientX - rect.left).toFixed(1)}px`);
        panel.style.setProperty('--py', `${(e.clientY - rect.top).toFixed(1)}px`);
        panel.style.setProperty('--sheen-opacity', '1');
      }
      lastHoveredPanel = panel;
    };

    const onScroll = () => {
      targetScroll = window.scrollY;
      schedule();
    };

    const onResize = () => {
      targetScroll = window.scrollY;
      schedule();
    };

    applyStyles();
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });

    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      if (lastHoveredPanel) lastHoveredPanel.style.setProperty('--sheen-opacity', '0');
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div
      ref={rootRef}
      aria-hidden="true"
      className="dynamic-backdrop fixed inset-0 pointer-events-none overflow-hidden z-0"
      data-variant={variant}
    >
      {/* Layer 1: Scroll-reactive ambient horizon wash */}
      <div className="dynamic-backdrop__horizon" />

      {/* Layer 2: Soft secondary counterweight glow shifting with scroll + mouse */}
      <div className="dynamic-backdrop__counterweight" />

      {/* Layer 3: Subtle parallax architectural contour lines */}
      <svg
        className="dynamic-backdrop__contours"
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <linearGradient id="urrakaContourStroke" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="rgba(148, 163, 184, 0.0)" />
            <stop offset="45%" stopColor="rgba(148, 163, 184, 0.09)" />
            <stop offset="100%" stopColor="rgba(34, 211, 238, 0.0)" />
          </linearGradient>
        </defs>
        <g fill="none" stroke="url(#urrakaContourStroke)" strokeWidth="1">
          <path d="M-120 180 C 260 110, 580 280, 960 190 S 1340 120, 1580 210" />
          <path d="M-120 380 C 310 310, 620 470, 1020 360 S 1350 310, 1580 410" />
          <path d="M-120 620 C 240 540, 650 700, 1040 580 S 1360 540, 1580 650" />
          <circle cx="1140" cy="240" r="320" opacity="0.45" />
          <circle cx="1140" cy="240" r="460" opacity="0.25" />
        </g>
      </svg>

      {/* Layer 4: Base ultra-subtle technical dot matrix with vertical scroll parallax */}
      <div className="dynamic-backdrop__dots" />

      {/* Layer 5: Cursor-illuminated fine grid & gentle spotlight */}
      <div className="dynamic-backdrop__cursor-grid" />
      <div className="dynamic-backdrop__spotlight" />
    </div>
  );
};
