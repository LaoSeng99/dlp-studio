import { useState } from 'react';
import { headerArgs, parseHeaders } from '../../../core/headers';
import { useT } from '../../../i18n/react';
import type { Msg } from '../../../shared/msg';
import { useActions, useApp } from '../../../store/context';
import { Button } from '../../components/controls';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import f from '../../components/Modal.module.css';

/** mock J1: a failed (usually 403) task gets a new link, request headers, or both, and resumes its .part. */
export function ReplaceUrlModal() {
  const id = useApp((a) => a.relinkId);
  return id ? <RelinkForm key={id} id={id} /> : null;
}

function RelinkForm({ id }: { id: string }) {
  const { t: tx, tr } = useT();
  const t = useApp((a) => a.tasks[id]);
  const { replaceUrl, closeRelink } = useActions();
  const [url, setUrl] = useState('');
  const [referer, setReferer] = useState('');
  const [other, setOther] = useState('');
  const [error, setError] = useState<Msg | null>(null);
  if (!t) return null;

  const { headers, bad } = parseHeaders(other, referer);
  const args = headerArgs(headers);
  const nothing = !url.trim() && headers.length === 0;
  const submit = () => setError(replaceUrl(id, url, headers));
  const why = t.error?.message;
  const status = typeof why === 'object' ? why.params?.status : undefined;

  return (
    <Modal
      title={tx('relink.title')}
      sub={status === undefined ? tx('relink.sub') : tx('relink.subWithStatus', { status })}
      width={560}
      onClose={closeRelink}
      foot={
        <>
          <span style={{ flex: 1 }} />
          <Button variant="soft" onClick={closeRelink}>
            {tx('common.cancel')}
          </Button>
          <Button onClick={submit} disabled={nothing || bad.length > 0}>
            <Icon name="retry" />
            {tx('relink.resume')}
          </Button>
        </>
      }
    >
      <div className={f.fm}>
        <label htmlFor="relink-url">{tx('relink.url')}</label>
        <div>
          <input id="relink-url" className={f.fi} autoFocus placeholder={tx('relink.urlPlaceholder')} value={url} onChange={(e) => setUrl(e.target.value)} />
          <div className={`${f.fh} ${error ? f.err : ''}`}>{error ? tr(error) : tx('relink.urlHint')}</div>
        </div>
        <label htmlFor="relink-referer">{tx('relink.referer')}</label>
        <div>
          <input id="relink-referer" className={f.fi} placeholder="https://…" value={referer} onChange={(e) => setReferer(e.target.value)} />
          <div className={f.fh}>{tx('relink.refererHint')}</div>
        </div>
        <label htmlFor="relink-other">{tx('relink.other')}</label>
        <div>
          <textarea id="relink-other" className={f.fi} style={{ height: 54, resize: 'none' }} placeholder={tx('relink.otherPlaceholder')} value={other} onChange={(e) => setOther(e.target.value)} />
          {bad.length > 0 && <div className={`${f.fh} ${f.err}`}>{tx('relink.bad', { lines: bad.join(tx('relink.badJoin')) })}</div>}
        </div>
      </div>
      {args.length > 0 && (
        <div className={f.cmd}>
          <div>{tx('relink.args')}</div>
          <div className={f.chips}>
            {args.map((a, i) => (
              <code key={i}>{a}</code>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
