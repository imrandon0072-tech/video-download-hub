import { MonitorPlay, Music, ShieldCheck, Smartphone, Sparkles, Zap } from 'lucide-react';
import { FEATURES } from '../data/siteData';

const ICON_MAP = {
  Zap,
  MonitorPlay,
  Music,
  Smartphone,
  ShieldCheck,
  Sparkles,
};

export default function Features() {
  return (
    <section id="features" className="border-b border-zinc-800/80 bg-[#050706] py-16 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-400">
            Why VIDEO DOWNLOAD HUB
          </p>
          <h2 className="mt-3 text-3xl font-bold text-white sm:text-4xl">
            Built for speed, quality, and simplicity.
          </h2>
          <p className="mt-4 text-base leading-relaxed text-zinc-400">
            No cluttered banners, no confusing redirects—just a crisp dark black and green workspace
            engineered for modern mobile and desktop browsers.
          </p>
        </div>

        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature) => {
            const Icon = ICON_MAP[feature.icon] || Zap;
            return (
              <article
                key={feature.id}
                className="group rounded-2xl border border-zinc-800 bg-zinc-950/80 p-6 transition hover:border-emerald-500/40 hover:bg-zinc-900/60"
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400 transition group-hover:bg-emerald-500 group-hover:text-zinc-950">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <h3 className="mt-5 text-lg font-bold text-white">{feature.title}</h3>
                <p className="mt-2.5 text-sm leading-relaxed text-zinc-400">
                  {feature.description}
                </p>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
