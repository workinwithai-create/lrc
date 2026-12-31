// /llms.txt: a plain-text guide that AI assistants can read and quote.
import { SITE_SUMMARY, SITE_URL } from '@/lib/seo/site';

export const dynamic = 'force-static';

export function GET() {
  const body = `# LRC Forge

> ${SITE_SUMMARY}

LRC Forge is part of Pipe Dreams Studio by WorkinWithAI (https://workinwithai.com). One WorkinWithAI account works across every tool.

## What it does

- Synced lyrics: upload a recording and get a timed .lrc file. Whisper and Deepgram produce the timestamps, and you can correct any line.
- Handwritten playback: watch each lyric line write itself on notebook paper as the song plays.
- Lyric Video Generator renders a full song or hook in portrait or landscape. Choose from three styles and export MP4 or WebM depending on browser support.
- Karaoke Player highlights words using enhanced LRC timestamps or estimates them for line-only files. Change speed or loop a section.
- Hook Extractor ranks chorus and repeated lines and exports 15–30 second WAV clips or sends them to the video generator.
- Song Structure Mapper lets you adjust detected boundaries, rename, split and merge sections, then save JSON for INK.
- Vocal Timing Coach measures entrances in an aligned solo vocal against line cues or a fixed beat grid. Tap practice is also available.

## Pricing

- LRC Forge: $9 a month, unlimited songs, cancel anytime.
- Forge Pass: $24 a month for all the Forge tools, including LRC Forge.
- Every new account gets one free song to try it.

## Pages

- [LRC Forge home](${SITE_URL}/): what it does, how it works, pricing
- [Creative Workshop](${SITE_URL}/workshop): karaoke player, lyric videos, hooks, song structure and timing practice
`;
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
