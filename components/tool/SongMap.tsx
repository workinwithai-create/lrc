'use client';

import { useState } from 'react';
import type { LrcLine } from '@/lib/lrc-timing';
import { editSongMap, type MapEdit, type SongSection } from '@/lib/song-features';

type Props = {
  sections: SongSection[];
  onChange: (next: SongSection[] | null) => void;
  lines: LrcLine[];
  title: string;
  time: number;
  seek: (at: number) => void;
  hasAudio: boolean;
};

const button = 'border border-ink px-3 py-2 min-h-11 text-xs font-bold hover:bg-gold/20 disabled:opacity-40 disabled:cursor-not-allowed';
const field = 'min-w-0 w-full border border-ink bg-paper p-2 text-base';
const clock = (seconds: number) => {
  const cs = Math.round(seconds * 100);
  return Math.floor(cs / 6000) + ':' + String(Math.floor(cs / 100) % 60).padStart(2, '0') +
    '.' + String(cs % 100).padStart(2, '0');
};

function downloadMap(title: string, sections: SongSection[]) {
  const data = {
    title, source: 'LRC Forge',
    sections: sections.map((s,i) => ({
      label: s.label.trim() || 'Section ' + (i+1), start: s.start, end: s.end,
      lyrics: s.lines.map(l => l.text),
    })),
  };
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  link.download = (title.toLowerCase().replace(/[^\p{L}\p{N}-]+/gu,'-').slice(0,48) || 'song') + '-song-map.json';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

function BoundaryEditor({section, index, previousStart, edit, time, hasAudio}: {
  section: SongSection; index: number; previousStart?: number;
  edit: (change: MapEdit) => void; time: number; hasAudio: boolean;
}) {
  const middle = section.lines[Math.floor(section.lines.length / 2)]?.seconds;
  const midpoint = middle > section.start ? middle : Number(((section.start+section.end)/2).toFixed(3));
  const [value,setValue] = useState(String(midpoint));
  const at = value ? Number(value) : NaN;
  const canMove = previousStart !== undefined && at > previousStart && at < section.end && at !== section.start;
  const canSplit = at > section.start && at < section.end;
  return <div className="border-t border-ink/20 pt-3 space-y-2">
    <div className="flex flex-wrap gap-2 items-end">
      <label className="flex-1 min-w-28 text-xs">Cut point (seconds)
        <input className={field+' block mt-1'} type="number" inputMode="decimal" step="any" value={value}
          min={previousStart ?? section.start} max={section.end} onChange={e => setValue(e.target.value)}/>
      </label>
      {hasAudio && <button type="button" className={button} onClick={() => setValue(time.toFixed(3))}>Use playhead</button>}
    </div>
    <div className="flex gap-2 flex-wrap">
      <button type="button" className={button} disabled={!canSplit} onClick={() => edit({type:'split', index, at})}>Split here</button>
      {previousStart !== undefined && <button type="button" className={button} disabled={!canMove}
        onClick={() => edit({type:'move', index, at})}>Move start here</button>}
    </div>
    <p className="text-xs text-mute leading-relaxed">
      Split between {section.start} and {Number(section.end.toFixed(3))} seconds.
      {previousStart !== undefined && ' Move the start between '+previousStart+' and '+Number(section.end.toFixed(3))+' seconds.'}
    </p>
  </div>;
}

export default function SongMap({sections, onChange, lines, title, time, seek, hasAudio}: Props) {
  const [selected,setSelected] = useState(0);
  const [notice,setNotice] = useState('');
  const [undo,setUndo] = useState<{sections:SongSection[]; index:number; source:LrcLine[]} | null>(null);
  const index = Math.min(selected, sections.length-1);
  const section = sections[index];
  const end = sections.at(-1)?.end ?? 0;

  function open(i: number) {
    setSelected(i);
    setNotice('');
    if (hasAudio) seek(sections[i].start);
  }

  function edit(change: MapEdit) {
    const next = editSongMap(sections,lines,change);
    if (next === sections) return;
    setUndo({sections,index,source:lines});
    onChange(next);
    if (change.type === 'split') setSelected(index+1);
    setNotice(change.type === 'merge' ? 'Sections merged.' : change.type === 'move' ? 'Start moved.' : 'New section selected.');
  }

  return <div className="space-y-4">
    <div className="forge-panel-heading">
      <h3>Song structure mapper</h3>
      <p>Choose a section to edit it. Without section tags, repeating lyrics and long pauses suggest the boundaries. Check them by ear before exporting.</p>
    </div>
    {!section ? <p className="text-sm">Load timed lyrics to see your arrangement.</p> : <>
      <div>
        <div className="flex justify-between text-xs font-bold mb-2">
          <span>{sections.length} {sections.length === 1 ? 'section' : 'sections'}</span>
          <span>{clock(end)}</span>
        </div>
        <div className="relative flex h-14 border-2 border-ink bg-ink" role="group" aria-label="Song timeline">
          {sections.map((s,i) => <button type="button" key={i}
            aria-label={(hasAudio ? 'Play ' : 'Select ') + (s.label || 'section') + ' at ' + clock(s.start)}
            aria-pressed={i === index}
            title={s.label+' · '+clock(s.start)}
            style={{width: ((s.end-s.start)/end)*100+'%'}}
            className={'min-w-0 overflow-hidden whitespace-nowrap text-center text-xs font-bold ' +
              'focus-visible:z-10 focus-visible:outline focus-visible:outline-blood ' +
              (i === index ? 'bg-gold text-ink' : i%2 ? 'bg-paper/30 text-paper' : 'bg-ink text-paper')}
            onClick={() => open(i)}>
            {(s.end-s.start)/end > .075 && i+1}
            {(s.end-s.start)/end > .17 && <span className="block px-1 text-xs font-normal truncate">{s.label}</span>}
          </button>)}
          {hasAudio && <span className="pointer-events-none absolute -inset-y-1 w-0.5 bg-blood ring-1 ring-paper"
            style={{left: Math.min(100, Math.max(0, 100*time/end))+'%'}}/>}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        <div className="relative flex-1 min-w-32">
          <select aria-label="Choose section" className={field+' font-bold truncate pr-7'} value={index} onChange={e => open(Number(e.target.value))}>
            {sections.map((s,i) => <option key={i} value={i}>{i+1} · {s.label || 'Untitled'}</option>)}
          </select>
        </div>
        {hasAudio && <button type="button" className={button} onClick={() => seek(section.start)}>▶ Play</button>}
      </div>

      <div className="border-2 border-ink p-3 sm:p-5 space-y-3">
        <p className="text-xs text-mute">{clock(section.start)} – {clock(section.end)} · {section.lines.length} {section.lines.length === 1 ? 'line' : 'lines'}</p>
        <label className="block text-xs">Section name
          <input aria-label={'Section '+(index+1)+' name'} value={section.label} maxLength={80}
            className="mt-1 w-full bg-transparent border-b-2 border-ink font-display uppercase text-2xl" onChange={e => {
              const label = e.target.value;
              onChange(sections.map((s,i) => i === index ? {...s,label} : s));
              setUndo(null);
              setNotice('');
            }}/>
        </label>
        <div className="max-h-36 overflow-auto font-serif italic text-xl leading-snug break-words">
          {section.lines.length ? section.lines.map((l,i) => <p key={i}>{l.text}</p>) :
            <p className="text-mute">No lyric entries in this section.</p>}
        </div>
        <BoundaryEditor key={index+'-'+section.start+'-'+section.end} section={section} index={index}
          previousStart={sections[index-1]?.start} edit={edit} time={time} hasAudio={hasAudio}/>
        <div className="flex gap-2 flex-wrap">
          {index+1 < sections.length && <button type="button" className={button} onClick={() => edit({type:'merge', index})}>Merge with next</button>}
          <button type="button" className={button} onClick={() => {
            setUndo({sections,index,source:lines});
            setSelected(0);
            onChange(null);
            setNotice('Detected map restored.');
          }}>Reset map</button>
          {undo && undo.source === lines && undo.sections.at(-1)?.end === end && <button type="button" className={button}
            onClick={() => { onChange(undo.sections); setSelected(undo.index); setUndo(null); setNotice('Edit undone.'); }}>Undo</button>}
        </div>
        <p role="status" className="text-xs empty:hidden">{notice}</p>
      </div>
      <button type="button" className="bg-ink text-paper px-4 py-3 text-sm font-bold hover:bg-blood"
        onClick={() => downloadMap(title,sections)}>Download INK song map (JSON)</button>
    </>}
  </div>;
}
