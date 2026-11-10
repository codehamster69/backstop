/**
 * The Backstop mark: a ball stopped by a bar (BRAND section 3, 32 grid).
 * `default`: Bone ball, Brass bar, for dark grounds. `ink`: one colour (currentColor,
 * Paper ink unless the parent sets a colour), for Paper or Brass grounds.
 */
export function Mark({
  size = 32,
  tone = "default",
  className,
  title,
}: {
  size?: number;
  tone?: "default" | "ink";
  className?: string;
  title?: string;
}) {
  const ink = tone === "ink";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      style={ink ? { color: "var(--paper-ink)" } : undefined}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <circle cx="16" cy="13" r="7.5" fill={ink ? "currentColor" : "#efe9dc"} />
      <rect x="3" y="21.5" width="26" height="4" rx="1" fill={ink ? "currentColor" : "#e8b04a"} />
    </svg>
  );
}
