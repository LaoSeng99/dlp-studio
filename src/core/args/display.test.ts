import { describe, expect, it } from 'vitest';
import { copyText, dataRootOf, displayTokens, exePath, freshTokens, maskQuery, psQuote } from './display';

describe('maskQuery', () => {
  it('hides every query value but keeps the keys', () => {
    expect(maskQuery('https://cdn.example/hls/master.m3u8?t=GFYT&s=179&e=14400')).toBe('https://cdn.example/hls/master.m3u8?t=…&s=…&e=…');
  });

  it('keeps the fragment and URLs without a query', () => {
    expect(maskQuery('https://example.com/watch?v=abc#t=10')).toBe('https://example.com/watch?v=…#t=10');
    expect(maskQuery('https://example.com/v/1')).toBe('https://example.com/v/1');
  });
});

describe('psQuote and copyText', () => {
  it('leaves plain args bare and single-quotes the rest', () => {
    expect(psQuote('--no-playlist')).toBe('--no-playlist');
    expect(psQuote('D:\\Videos')).toBe('D:\\Videos');
    expect(psQuote('http:exp=1:8')).toBe('http:exp=1:8');
    expect(psQuote('D:\\My Videos')).toBe("'D:\\My Videos'");
    expect(psQuote('download:DLP|%(info.format_id)s')).toBe("'download:DLP|%(info.format_id)s'");
    expect(psQuote('$env:x')).toBe("'$env:x'");
    expect(psQuote("it's")).toBe("'it''s'");
    expect(psQuote('')).toBe("''");
  });

  it('quotes a URL with & so PowerShell does not split it', () => {
    expect(psQuote('https://e.x/a?b=1&c=2')).toBe("'https://e.x/a?b=1&c=2'");
  });

  it('starts with the call operator and the quoted exe', () => {
    expect(copyText('C:\\Users\\A B\\bin\\yt-dlp\\yt-dlp.exe', ['-P', 'D:\\V'])).toBe("& 'C:\\Users\\A B\\bin\\yt-dlp\\yt-dlp.exe' -P D:\\V");
  });
});

describe('exePath', () => {
  it('follows the bin layout of deps.rs', () => {
    expect(exePath('yt-dlp', 'C:\\L\\dlp-studio\\bin\\')).toBe('C:\\L\\dlp-studio\\bin\\yt-dlp\\yt-dlp.exe');
    expect(exePath('ffmpeg', 'C:\\L\\dlp-studio\\bin')).toBe('C:\\L\\dlp-studio\\bin\\ffmpeg\\ffmpeg.exe');
    expect(exePath('ffprobe', 'C:\\L\\dlp-studio\\bin')).toBe('C:\\L\\dlp-studio\\bin\\ffmpeg\\ffprobe.exe');
  });
});

describe('displayTokens', () => {
  const ctx = { dataRoot: dataRootOf('C:\\Users\\a\\AppData\\Local\\dlp-studio\\bin') };

  it('shortens the data folder wherever it appears, case-insensitively, and keeps the full arg for hover', () => {
    const [ff, deno] = displayTokens([{ tag: 'iso', args: ['C:\\users\\a\\appdata\\local\\dlp-studio\\bin\\ffmpeg', 'deno:C:\\Users\\a\\AppData\\Local\\dlp-studio\\bin\\deno\\deno.exe'] }], ctx);
    expect(ff).toEqual({ text: '…\\dlp-studio\\bin\\ffmpeg', full: 'C:\\users\\a\\appdata\\local\\dlp-studio\\bin\\ffmpeg', tag: 'iso' });
    expect(deno.text).toBe('deno:…\\dlp-studio\\bin\\deno\\deno.exe');
  });

  it('leaves the download folder as it is', () => {
    expect(displayTokens([{ tag: 'mode', args: ['-P', 'D:\\Videos'] }], ctx).map((t) => [t.text, t.full])).toEqual([['-P', null], ['D:\\Videos', null]]);
  });

  it('masks query values in the url segment only', () => {
    const [u] = displayTokens([{ tag: 'url', args: ['https://e.x/m.m3u8?token=abc'] }], ctx);
    expect(u.text).toBe('https://e.x/m.m3u8?token=…');
    expect(u.full).toBe('https://e.x/m.m3u8?token=abc');
  });

  it('shows the <url> placeholder as is', () => {
    expect(displayTokens([{ tag: 'url', args: ['<url>'] }], ctx)[0]).toEqual({ text: '<url>', full: null, tag: 'url' });
  });

  it('hides header values but keeps the name', () => {
    const t = displayTokens([{ tag: 'opts', args: ['--add-headers', 'Authorization:Bearer x', '--add-headers', 'Referer:https://e.x/'] }], ctx);
    expect(t.map((x) => x.text)).toEqual(['--add-headers', "'Authorization:…'", '--add-headers', 'Referer:…']);
    expect(t[1].full).toBe('Authorization:Bearer x');
  });
});

describe('freshTokens', () => {
  it('marks only args the previous list did not have', () => {
    expect([...freshTokens(['-f', 'a', '--x'], ['-f', 'b', '--x'])]).toEqual([1]);
  });

  it('counts repeats, so a second copy of an arg is new', () => {
    expect([...freshTokens(['--print', 'x'], ['--print', 'x', '--print', 'y'])]).toEqual([2, 3]);
  });

  it('does not light up a row that only shifted', () => {
    expect([...freshTokens(['a', 'b', 'c'], ['z', 'a', 'b', 'c'])]).toEqual([0]);
  });
});
