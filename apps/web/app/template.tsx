import type { ReactNode } from "react";

/** Re-mounts on every navigation, so the CSS animation on .route-in replays. Server component: no JavaScript. */
export default function Template({ children }: { children: ReactNode }) {
  return <div className="route-in">{children}</div>;
}
