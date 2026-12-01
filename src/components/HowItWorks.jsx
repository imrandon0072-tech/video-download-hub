import { HOW_IT_WORKS_STEPS } from '../data/siteData';

export default function HowItWorks() {
  return (
    <section id="how-it-works" className="border-b border-zinc-800/80 bg-[#050706] py-16 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-400">
            How It Works
          </p>
          <h2 className="mt-3 text-3xl font-bold text-white sm:text-4xl">
            Download any video in three simple steps.
          </h2>
          <p className="mt-4 text-base leading-relaxed text-zinc-400">
            Designed around a clean, distraction-free workflow for fast link parsing and media
            format selection.
          </p>
        </div>

        <div className="mt-12 grid gap-6 md:grid-cols-3">
          {HOW_IT_WORKS_STEPS.map((item) => (
            <div
              key={item.step}
              className="rounded-2xl border border-zinc-800 bg-zinc-950/80 p-6 transition hover:border-emerald-500/40"
            >
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 font-display text-lg font-bold text-emerald-400">
                {item.step}
              </span>
              <h3 className="mt-5 text-xl font-bold text-white">{item.title}</h3>
              <p className="mt-2.5 text-sm leading-relaxed text-zinc-400">{item.description}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
