"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { CatchScene } from "./brand/CatchScene";
import { useReducedMotion } from "./brand/useReducedMotion";
import { hasWebGL2, preflight, urlMode, type FallbackReason } from "./gl/support";

export type StoryStep = { title: string; t: number; body: ReactNode };

type FilmProps = { steps: StoryStep[]; onFallback: (r: FallbackReason) => void };

type Mode = "static" | "film";
type Anchor = { step: number; top: number };

/** The chapter heading nearest the middle of the screen, and where it sits now. */
function readAnchor(): Anchor | null {
  if (window.scrollY <= 0) return null;
  let best: Anchor | null = null;
  let dist = Infinity;
  document.querySelectorAll<HTMLElement>("[data-testid=scroll-story] [data-step]").forEach((li) => {
    const h = li.querySelector("h2");
    if (!h) return;
    const top = h.getBoundingClientRect().top;
    const d = Math.abs(top - window.innerHeight / 2);
    if (d < dist) {
      dist = d;
      best = { step: Number(li.dataset.step), top };
    }
  });
  return best;
}

/**
 * How it works. Server-renders the static story (the fallback). On a device that can run the
 * Underwater scene it becomes the scroll film (PX03); reduced motion, Save-Data, no WebGL2,
 * `?gl=off` or a GL failure keep or bring back the static story.
 */
export function ScrollStory({ steps }: { steps: StoryStep[] }) {
  const reduce = useReducedMotion();
  const [mode, setMode] = useState<Mode>("static");
  const [reason, setReason] = useState<FallbackReason | null>(null);
  const failed = useRef(false);
  // PX05: the film's module is loaded before the switch, so the static story stays on screen until the film
  // can render in the same frame. (With next/dynamic it rendered nothing while loading: the page collapsed
  // and grew back, a layout shift of about 0.5.)
  const [Film, setFilm] = useState<ComponentType<FilmProps> | null>(null);
  const anchor = useRef<Anchor | null>(null);

  const switchTo = (m: Mode, r: FallbackReason | null) => {
    anchor.current = readAnchor();
    setMode(m);
    setReason(r);
  };

  useEffect(() => {
    if (failed.current) return;
    const pre: FallbackReason | null = reduce ? "reduced-motion" : urlMode() === "off" ? "off" : preflight();
    if (pre) return switchTo("static", pre);
    if (!hasWebGL2(urlMode() !== "force")) return switchTo("static", "no-webgl2");
    let dead = false;
    import(/* webpackChunkName: "story-film" */ "./gl/story/StoryFilm")
      .then((m) => {
        if (dead || failed.current) return;
        setFilm(() => m.StoryFilm);
        switchTo("film", null);
      })
      .catch(() => !dead && switchTo("static", "error"));
    return () => {
      dead = true;
    };
  }, [reduce]);

  // Keep the reader on the same chapter across a layout switch.
  useLayoutEffect(() => {
    const a = anchor.current;
    anchor.current = null;
    if (!a) return;
    const h = document.querySelector(`[data-testid=scroll-story] [data-step="${a.step}"] h2`);
    if (h) window.scrollBy(0, h.getBoundingClientRect().top - a.top);
  });

  if (mode === "film" && Film) {
    return (
      <Film
        steps={steps}
        onFallback={(r) => {
          failed.current = true;
          switchTo("static", r);
        }}
      />
    );
  }
  return <ScrollStoryStatic steps={steps} reason={reason} />;
}

/** The Catch stays pinned while the reader scrolls through the steps; the step in view sets the scene time. */
export function ScrollStoryStatic({ steps, reason = null }: { steps: StoryStep[]; reason?: FallbackReason | null }) {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.step));
        }
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    refs.current.forEach((n) => n && io.observe(n));
    return () => io.disconnect();
  }, []);

  return (
    <div className="grid gap-x-6 lg:grid-cols-12" data-testid="scroll-story" data-story-mode="static" data-story-reason={reason ?? undefined}>
      <div className="sticky top-0 z-10 -mx-4 bg-deep px-4 pb-3 pt-3 md:-mx-6 md:px-6 lg:top-24 lg:col-span-6 lg:mx-0 lg:self-start lg:bg-transparent lg:p-0">
        <div className="w-full max-w-[473px] lg:max-w-none">
          <CatchScene mode="controlled" t={steps[active]?.t} showReplay={false} />
        </div>
      </div>
      <ol className="lg:col-span-5 lg:col-start-8">
        {steps.map((s, i) => (
          <li
            key={s.title}
            ref={(n) => {
              refs.current[i] = n;
            }}
            data-step={i}
            className="flex min-h-[50vh] items-center"
          >
            <div className="flex gap-4">
              <span className="num font-display text-[30px] leading-[1.1] text-fog" aria-hidden>
                {i + 1}
              </span>
              <div>
                <h2 className="t-title">{s.title}</h2>
                <div className="mt-3 max-w-[62ch] space-y-3 text-mist">{s.body}</div>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
