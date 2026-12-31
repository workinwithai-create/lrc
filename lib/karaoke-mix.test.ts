import { it } from 'node:test';
import assert from 'node:assert/strict';
import { centerDelay, centerImpulse, stemHeadroom, validateTrack } from './karaoke-mix.ts';

it('has matched phase and decreasing vocal output across slider positions', () => {
  for (const rate of [44100,48000,96000]) {
    const h = centerImpulse(rate);
    assert.deepEqual(h, h.slice().reverse());
    for (const frequency of [300,600,1100,2400,4000,6000,8200]) {
      const response = h.reduce((sum,tap,i) => sum + tap*Math.cos(2*Math.PI*frequency*(i-centerDelay)/rate),0);
      let previous = 1.1;
      for (const vocals of [1,.75,.5,.25,0]) {
        const amplitude = Math.abs(1 + (vocals-1)*response);
        assert.ok(amplitude < previous);
        previous = amplitude;
      }
      assert.ok(previous < .05);
    }
  }
});

it('keeps center bass below the vocal band instead of removing all mono content', () => {
  const response = centerImpulse(48000).reduce((sum,tap,i) => sum + tap*Math.cos(2*Math.PI*40*(i-centerDelay)/48000),0);
  assert.ok(Math.abs(response) < .15);
});

it('checks stem duration and accepts small MP3 padding only', () => {
  validateTrack(244.92,244.8935);
  for (const duration of [NaN,0,601,239,244.65,245.1]) {
    assert.throws(() => validateTrack(244.92,duration));
  }
});

it('leaves quiet stems unchanged and protects both solos and the summed mix', () => {
  function mono(values:number[]) {
    return { numberOfChannels:1, getChannelData:()=>Float32Array.from(values) } as AudioBuffer;
  }
  assert.equal(stemHeadroom(mono([.2]),mono([.3])),1);
  assert.equal(stemHeadroom(mono([1]),mono([1])),.5);
  assert.equal(stemHeadroom(mono([1,2]),mono([-1,-2])),.5);
});
