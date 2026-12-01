"use client";

import { useState } from "react";

/** Copies an absolute cover link to the clipboard. `path` is like `/c/<market>`. */
export function CopyLink({ path, label = "Share cover link" }: { path: string; label?: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    const url = `${window.location.origin}${path}`;
    try {
      await navigator.clipboard.writeText(url);
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    } catch {
      window.prompt("Copy this link", url);
    }
  };
  return (
    <button type="button" onClick={copy} className="text-sm underline-offset-4 transition hover:underline" data-testid="share-cover-link">
      {done ? "Link copied" : label}
    </button>
  );
}
