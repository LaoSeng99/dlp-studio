import { describe, expect, it } from 'vitest';
import { errorLines, humanizeError, type ErrorCode } from './outcome';

describe('errorLines', () => {
  it('joins a bare ERROR: with the next line (retry-fragments.md #3)', () => {
    const lines = [
      'ERROR: ',
      '[download] Got error: HTTP Error 404: Not Found. Giving up after 2 retries',
      'ERROR: fragment 3 not found, unable to continue',
    ];
    expect(errorLines(lines)).toEqual([
      '[download] Got error: HTTP Error 404: Not Found. Giving up after 2 retries',
      'fragment 3 not found, unable to continue',
    ]);
  });

  it('ignores WARNING lines and a bare ERROR: at the very end', () => {
    expect(errorLines(['WARNING: Live HLS streams are not supported', 'ERROR: '])).toEqual([]);
  });
});

describe('humanizeError', () => {
  it.each<[string, string[], ErrorCode]>([
    [
      'fragment abort, 404 on the fragment',
      ['ERROR: ', 'Giving up after 1 retries', 'ERROR: fragment 3 not found, unable to continue'],
      'fragment',
    ],
    [
      'fragment abort caused by 403 is denied, not auto-retried',
      [
        'ERROR: ',
        '[download] Got error: HTTP Error 403: Forbidden. Giving up after 10 retries',
        'ERROR: fragment 7 not found, unable to continue',
      ],
      'denied',
    ],
    [
      'expired signed link (retry-fragments.md signed #2)',
      ['ERROR: [generic] master: Unable to download webpage: HTTP Error 403: Forbidden (caused by <HTTPError 403: Forbidden>)'],
      'denied',
    ],
    ['410 gone', ['ERROR: [generic] x: Unable to download webpage: HTTP Error 410: Gone'], 'denied'],
    [
      'login required',
      ['ERROR: [site] abc: This video is only available for registered users. Use --cookies-from-browser or --cookies for the authentication.'],
      'login',
    ],
    ['bot check', ["ERROR: [site] abc: Sign in to confirm you're not a bot."], 'login'],
    ['geo', ['ERROR: [site] abc: The uploader has not made this video available in your country.'], 'geo'],
    ['geo restriction', ['ERROR: [site] abc: This video is not available from your location due to geo restriction'], 'geo'],
    ['removed', ['ERROR: [site] abc: Video unavailable. This video has been removed by the uploader'], 'unavailable'],
    ['404 page', ['ERROR: [generic] clip: Unable to download webpage: HTTP Error 404: Not Found'], 'unavailable'],
    ['unsupported', ['ERROR: Unsupported URL: https://example.com/page'], 'unsupported'],
    [
      'preset format missing (verified on local DASH with -f best)',
      ['ERROR: [generic] manifest: Requested format is not available. Use --list-formats for a list of available formats'],
      'format',
    ],
    ['extraction 503 (stage3-io.md #6)', ['ERROR: [generic] clip: Unable to download webpage: HTTP Error 503'], 'server'],
    [
      'DNS failure',
      ['ERROR: [generic] x: Unable to download webpage: <urlopen error [Errno 11001] getaddrinfo failed>'],
      'network',
    ],
    ['timeout', ['ERROR: [download] Got error: The read operation timed out'], 'network'],
    [
      'concurrent fragment temp file lost',
      ["ERROR: unable to open for writing: [Errno 2] No such file or directory: 'v.mp4.part-Frag12'"],
      'part-frag',
    ],
  ])('%s', (_name, lines, code) => {
    expect(humanizeError(lines, 1).code).toBe(code);
  });

  it('puts the HTTP status into the denied message', () => {
    expect(humanizeError(['ERROR: HTTP Error 401: Unauthorized'], 1).message).toBe(
      '链接被拒绝（401）：可能已过期、换了网络，或需要来源页',
    );
  });

  it('falls back to the last ERROR text, without the prefix', () => {
    expect(humanizeError(['ERROR: first thing', 'noise', 'ERROR: [x] something odd'], 1)).toEqual({
      code: 'unknown',
      message: '[x] something odd',
    });
  });

  it('without any ERROR line uses the last non-empty line, then the exit code', () => {
    expect(humanizeError(['Traceback ...', 'KeyError: x', '  '], 1).message).toBe('KeyError: x');
    expect(humanizeError([], 3221225786).message).toBe('yt-dlp 退出码 3221225786');
    expect(humanizeError([], null).message).toBe('yt-dlp 退出码 未知');
  });
});
