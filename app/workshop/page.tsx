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
  return <main className="forge-stage">
    <nav className="forge-nav" aria-label="Workshop">
      <Link href="/" className="forge-logo">
        <svg aria-hidden="true" viewBox="0 0 32 32" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
          <path d="M2 14v4M7.5 9v14M13 3v26M18.5 11v10M24 6v20M29.5 13v6"/>
        </svg>LRC Forge
      </Link>
      <Link href="/tool">Generate lyrics
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 19 19 5M6 5h13v13"/></svg></Link>
    </nav>
    <FeatureStudio initialTab={initialTab}/>
    <footer className="forge-foot">
      <Link href="/dashboard">Open a saved song from your catalog <span aria-hidden="true">→</span></Link>
      <p>Files stay in this browser. Download your edits before leaving.</p>
    </footer>
  </main>;
}
