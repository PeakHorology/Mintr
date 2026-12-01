"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";

/**
 * The Tutorials row on the home page. However many tutorials there are, they stay on one line
 * and slide sideways, so Recents and the library never get pushed down. The arrows only show
 * when there is more to see.
 */
export function TutorialCarousel({ children }: { children: ReactNode }) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [canBack, setCanBack] = useState(false);
  const [canForward, setCanForward] = useState(false);

  const measure = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    setCanBack(track.scrollLeft > 2);
    setCanForward(track.scrollLeft + track.clientWidth < track.scrollWidth - 2);
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    for (const card of Array.from(track.children)) observer.observe(card);
    track.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      track.removeEventListener("scroll", measure);
    };
  }, [measure, children]);

  const slide = (direction: 1 | -1) => {
    const track = trackRef.current;
    if (!track) return;
    // One screenful at a time, less a little so the last card seen stays in view.
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    track.scrollBy({ left: direction * Math.max(track.clientWidth - 80, 200), behavior: still ? "auto" : "smooth" });
  };

  const overflowing = canBack || canForward;

  return (
    <section className="dashboard-home-section" aria-label="Tutorials">
      <div className="dashboard-subsection-header tutorial-carousel-header">
        <h2>Tutorials</h2>
        <span>Guided modeling</span>
        {overflowing ? (
          <div className="tutorial-carousel-arrows">
            <button type="button" className="tutorial-carousel-arrow" aria-label="Previous tutorials" disabled={!canBack} onClick={() => slide(-1)}>
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <button type="button" className="tutorial-carousel-arrow" aria-label="More tutorials" disabled={!canForward} onClick={() => slide(1)}>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>
      <div className={`tutorial-carousel${canBack ? " can-back" : ""}${canForward ? " can-forward" : ""}`}>
        <div className="tutorial-row tutorial-carousel-track" ref={trackRef}>
          {children}
        </div>
      </div>
    </section>
  );
}
