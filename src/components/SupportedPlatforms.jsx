import { ArrowUpRight, PlaySquare } from 'lucide-react';
import { SUPPORTED_PLATFORMS } from '../data/siteData';

export default function SupportedPlatforms({ onSelectSample }) {
  return (
    <section id="platforms" className="border-b border-zinc-800/80 bg-[#050706] py-16 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-400">
            Supported Platforms
          </p>
          <h2 className="mt-3 text-3xl font-bold text-white sm:text-4xl">
            One hub for every major video source.
          </h2>
          <p className="mt-4 text-base leading-relaxed text-zinc-400">
            Paste links from social networks, creator platforms, or direct MP4 URLs. Select any
            platform below to test a sample link right away.
          </p>
        </div>

        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {SUPPORTED_PLATFORMS.map((platform) => (
            <article
              key={platform.id}
              className="group flex flex-col justify-between rounded-2xl border border-zinc-800 bg-zinc-950/80 p-5 transition hover:border-emerald-500/50 hover:bg-zinc-900/70"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400">
                    <PlaySquare className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="rounded-full border border-zinc-800 bg-black px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
                    {platform.maxQuality}
                  </span>
                </div>

                <h3 className="mt-4 text-lg font-bold text-white">{platform.name}</h3>
                <p className="mt-1 text-xs font-semibold text-zinc-500">{platform.formats}</p>
                <p className="mt-2.5 text-sm leading-relaxed text-zinc-400">
                  {platform.description}
                </p>
              </div>

              <div className="mt-5 border-t border-zinc-800/80 pt-4">
                <button
                  type="button"
                  onClick={() => onSelectSample(platform.sampleUrl)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 transition hover:text-emerald-300"
                >
                  Test {platform.name} Link
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
