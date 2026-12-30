import type { Metadata } from 'next';
import Link from 'next/link';
import FeatureStudio from '@/components/tool/FeatureStudio';

export const metadata: Metadata = {
  title: 'Creative Workshop — lyric videos, karaoke and hooks | LRC Forge',
  description: 'Make a lyric video, play karaoke, pull the hook, map song structure and practice vocal timing from your .lrc file and recording, right in the browser.',
  alternates: { canonical: '/workshop' },
};

type Feature = 'karaoke'|'video'|'timing'|'snippets'|'structure';
export default async function WorkshopPage({searchParams}:{searchParams:Promise<{feature?:string}>}) {
  const {feature}=await searchParams;
  const known=['karaoke','video','timing','snippets','structure'];
  const initialTab=(known.includes(feature||'')?feature:'karaoke') as Feature;
  return <main className="max-w-5xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-5">
    <nav className="flex flex-wrap gap-3 items-center justify-between border-b-2 border-ink pb-5">
      <Link href="/" className="font-display text-xl sm:text-3xl uppercase">← LRC Forge</Link>
      <Link href="/tool" className="bg-blood text-paper px-3 py-3 font-display uppercase text-sm sm:text-base">Generate lyrics →</Link>
    </nav>
    <FeatureStudio initialTab={initialTab}/>
    <p className="font-serif italic text-mute text-center">Workshop files stay in your browser. Download your edits before leaving.</p>
    <div className="text-center"><Link className="font-mono text-xs underline underline-offset-4" href="/dashboard">Open a saved song from your catalog →</Link></div>
  </main>;
}
