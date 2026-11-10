"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CatchScene } from "./brand/CatchScene";

export type StoryStep = { title: string; t: number; body: ReactNode };

/** The Catch stays pinned while the reader scrolls through the steps; the step in view sets the scene time. */
export function ScrollStory({ steps }: { steps: StoryStep[] }) {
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
    <div className="grid gap-x-6 lg:grid-cols-12" data-testid="scroll-story">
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
            className="flex min-h-[60vh] items-center lg:min-h-[70vh]"
          >
            <div className="flex gap-4">
              <span className="num font-display text-[30px] leading-[1.1] text-brass" aria-hidden>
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
