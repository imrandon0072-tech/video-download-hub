import { ArrowUp, Instagram, Youtube } from 'lucide-react';
import { NAV_LINKS, SITE_INFO } from '../data/siteData';
import BrandLogo from './BrandLogo';

export default function Footer() {
  return (
    <footer className="border-t border-emerald-500/15 bg-[#050706] py-10">
      <div className="mx-auto flex max-w-7xl flex-col gap-8 px-4 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
        <div>
          <div className="flex items-center gap-2.5">
            <BrandLogo size="sm" />
            <span className="font-display text-base font-bold text-white">{SITE_INFO.name}</span>
          </div>
          <p className="mt-2 text-xs text-zinc-400">{SITE_INFO.tagline}</p>
        </div>

        <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="text-xs font-medium text-zinc-400 transition hover:text-emerald-400"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="flex flex-col gap-3">
          <a href="https://www.instagram.com/imran._0072/" target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3 transition hover:border-pink-500/50">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-pink-500/10 text-pink-400">
              <Instagram className="h-8 w-8" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-white">Instagram</span>
              <span className="block text-xs text-zinc-400">imran._0072</span>
            </span>
            <span className="text-xs font-semibold text-pink-400">Follow ↗</span>
          </a>
          <a href="https://youtube.com/@jalimlive_0072?si=UoeaB2EFqEAkyoYw" target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3 transition hover:border-red-500/50">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-red-500/10 text-red-400">
              <Youtube className="h-8 w-8" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-white">YouTube</span>
              <span className="block text-xs text-zinc-400">JALIMLIVE_0072</span>
            </span>
            <span className="text-xs font-semibold text-red-400">Subscribe ↗</span>
          </a>
        </div>

        <div className="flex items-center justify-between gap-4 md:justify-end">
          <p className="text-xs text-zinc-500">
            &copy; {SITE_INFO.copyrightYear} {SITE_INFO.name}. All rights reserved.
          </p>
          <a
            href="#top"
            aria-label="Back to top"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 transition hover:border-emerald-500/40 hover:text-emerald-400"
          >
            <ArrowUp className="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
      </div>
    </footer>
  );
}
