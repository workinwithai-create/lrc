import type { Metadata } from 'next';
import Link from 'next/link';
import StructuredData from '@/components/StructuredData';
import styles from './landing.module.css';

export const metadata: Metadata = { alternates: { canonical: '/' } };

// Billing is on the WorkinWithAI hub — same destination as /pricing.
const HUB_PRICING = 'https://workinwithai.com/#pricing';

const steps = [
  ['Choose a recording', 'Start with an MP3, M4A or WAV from your computer or the Files app on your phone.'],
  ['Sync the lyrics', 'The studio transcribes your song and times each line. Listen back and adjust any cue by ear.'],
  ['Play it back', 'Watch the words appear in handwriting, download an .lrc for INK or take your song into the workshop.'],
];

const tools = [
  ['karaoke', 'Karaoke player', 'Loop a chorus or slow down a verse. Follow the highlighted words, with estimated timing for lines that have no word cues.'],
  ['video', 'Lyric video generator', 'Load separate vocal and instrumental tracks to set a guide vocal before export. Save a full song or a clip in MP4 or WebM, depending on your browser.'],
  ['timing', 'Vocal timing coach', 'Compare a solo take with your lyric cues or beat grid. See where you came in early or late, down to the millisecond.'],
  ['snippets', 'Hook extractor', 'Find repeated lines, audition a 15–30 second clip and save it as a WAV or a vertical lyric video.'],
  ['structure', 'Song structure mapper', 'Mark verses, choruses and breaks. Move boundaries, split or merge sections and download the arrangement as JSON for INK.'],
];

const plans = [
  {
    title: 'LRC Forge', price: 9, summary: 'Unlimited songs. Cancel anytime.',
    features: ['Unlimited .lrc generations', 'Smart or Strict mode', 'One login across every Forge tool'],
    action: 'Get it on WorkinWithAI',
  },
  {
    title: 'The Forge Pass', price: 24, summary: 'All five Forge tools on one bill.',
    features: ['LRC Forge included', 'Tools to record, polish, master, release and present your music', 'New Forge tools as they ship'],
    action: 'Get the Forge Pass',
  },
];

function Arrow() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 12h16m-7-7 7 7-7 7" />
  </svg>;
}

export default function LandingPage() {
  return (
    <main className={styles.page}>
      <StructuredData />
      <div className={styles.stage}>
        <nav className={styles.nav} aria-label="Main">
          <a href="/" className={styles.logo} aria-label="LRC Forge home">
            <svg aria-hidden="true" width="32" height="32" viewBox="0 0 32 32" fill="none"
              stroke="currentColor" strokeWidth="2.7" strokeLinecap="round">
              <path d="M2 14v4m5-9v14m6-20v26m6-18v10m6-15v20m5-12v4" />
            </svg>
            LRC Forge
          </a>
          <a href="#creative-workshop" className={styles.navWorkshop}>Workshop</a>
          <a href="#pricing">Pricing</a>
          <a href="/login" className={styles.signIn}>Sign in</a>
        </nav>

        <section className={styles.hero}>
          <h1>Your lyrics,<br /><em>on stage.</em></h1>
          <p>Sync lyrics to your recording, then turn it into a karaoke video with just enough vocal to guide you.</p>
          <div className={styles.actions}>
            <Link href="/tool" className={styles.primary}>Open studio <Arrow /></Link>
            <Link href="/workshop" className={styles.secondary}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="8.5" y="2" width="7" height="13" rx="3.5" />
                <path d="M5 11.5a7 7 0 0 0 14 0m-7 7v3m-3 0h6" />
              </svg>
              Karaoke workshop
            </Link>
          </div>
        </section>
        <a href="#how-it-works" className={styles.explore}>How it works <Arrow /></a>
      </div>

      <section className={styles.section} id="how-it-works" aria-label="How it works">
        <ol className={styles.steps}>
          {steps.map(([title, description], i) => <li key={title}>
            <span className={styles.label} aria-hidden="true">0{i + 1}</span>
            <h2>{title}</h2>
            <p>{description}</p>
          </li>)}
        </ol>
      </section>

      <section className={styles.section} id="creative-workshop">
        <div className={styles.workshop}>
          <header>
            <p className={styles.label}>Creative workshop</p>
            <h2>Bring a song.<br /><em>Try a take.</em></h2>
            <p>Already have timed lyrics? Open a tool and load your .lrc and recording once. Your files stay in your browser.</p>
          </header>
          <ul>
            {tools.map(([key, name, description]) => (
              <li key={key}>
                <Link href={'/workshop?feature=' + key} className={styles.tool}>
                  <h3>{name}</h3>
                  <Arrow />
                  <p>{description}</p>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className={styles.section} id="pricing">
        <header className={styles.pricing}>
          <h2>Pricing</h2>
          <p>Every new account includes <strong>one free song.</strong></p>
        </header>
        <div className={styles.plans}>
          {plans.map((plan, i) =>
            <article key={plan.title}>
              <h3>{plan.title}</h3>
              <p className={styles.price}><span>${plan.price}</span> / month</p>
              <p>{plan.summary}</p>
              <ul>{plan.features.map(feature => <li key={feature}>{feature}</li>)}</ul>
              <a href={HUB_PRICING} className={i ? styles.primary : styles.secondary}>
                {plan.action} <Arrow />
              </a>
            </article>
          )}
        </div>
      </section>

      <footer className={styles.footer}>
        <span>© 2026 · Mark Parsons Jr. · Monterey, CA</span>
        <Link href="/pricing">Pricing</Link>
        <a href="/login">Sign in</a>
        <a href="mailto:hello@lrcforge.com">Contact</a>
      </footer>
    </main>
  );
}
