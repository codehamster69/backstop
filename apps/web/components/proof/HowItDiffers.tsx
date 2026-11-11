import Link from "next/link";

const ROWS = [
  { name: "A stop-loss", body: "A wick still sells you at the bottom. You lock in the loss and the bounce is gone." },
  { name: "Lower leverage", body: "Keeps you alive, but gives up the trade you wanted to make." },
  { name: "Backstop", body: "Keep the position size. The cost is capped, known before you buy, and paid only if the price touches your line.", brass: true },
];

export function HowItDiffers() {
  return (
    <section aria-label="How Backstop differs" className="mt-14" data-testid="how-it-differs">
      <h2 className="t-title mb-5">How it differs</h2>
      <div className="grid gap-4 md:grid-cols-3">
        {ROWS.map((r) => (
          <div key={r.name} className="card-pad">
            <div className={`t-h3 ${r.brass ? "text-brass" : ""}`}>{r.name}</div>
            <p className="mt-2 text-mist">{r.body}</p>
          </div>
        ))}
      </div>
      <p className="t-fine mt-3">
        The fuller comparison, with costs and limits, is on the <Link href="/risks" className="underline underline-offset-4">risks page</Link>.
      </p>
    </section>
  );
}
