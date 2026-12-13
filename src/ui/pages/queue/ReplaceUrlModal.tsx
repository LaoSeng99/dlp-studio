import { useState } from 'react';
import { headerArgs, parseHeaders } from '../../../core/headers';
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
  const t = useApp((a) => a.tasks[id]);
  const { replaceUrl, closeRelink } = useActions();
  const [url, setUrl] = useState('');
  const [referer, setReferer] = useState('');
  const [other, setOther] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!t) return null;

  const { headers, bad } = parseHeaders(other, referer);
  const args = headerArgs(headers);
  const nothing = !url.trim() && headers.length === 0;
  const submit = () => setError(replaceUrl(id, url, headers));
  const code = t.error?.message.match(/（(\d{3})）/)?.[1];

  return (
    <Modal
      title="这个链接被拒绝了"
      sub={`${code ? `服务器返回 ${code}。` : ''}换一个新链接，或者补上请求头再试`}
      width={560}
      onClose={closeRelink}
      foot={
        <>
          <span style={{ flex: 1 }} />
          <Button variant="soft" onClick={closeRelink}>
            取消
          </Button>
          <Button onClick={submit} disabled={nothing || bad.length > 0}>
            <Icon name="retry" />
            续传
          </Button>
        </>
      }
    >
      <div className={f.fm}>
        <label htmlFor="relink-url">新链接</label>
        <div>
          <input id="relink-url" className={f.fi} autoFocus placeholder="粘贴重新获取的链接" value={url} onChange={(e) => setUrl(e.target.value)} />
          <div className={`${f.fh} ${error ? f.err : ''}`}>{error ?? '文件名不变，接着已经下载的部分继续'}</div>
        </div>
        <label htmlFor="relink-referer">来源页</label>
        <div>
          <input id="relink-referer" className={f.fi} placeholder="https://…" value={referer} onChange={(e) => setReferer(e.target.value)} />
          <div className={f.fh}>很多视频站要求带上播放页地址（Referer）</div>
        </div>
        <label htmlFor="relink-other">其他</label>
        <div>
          <textarea id="relink-other" className={f.fi} style={{ height: 54, resize: 'none' }} placeholder="每行一个，例如 Origin: https://player.example" value={other} onChange={(e) => setOther(e.target.value)} />
          {bad.length > 0 && <div className={`${f.fh} ${f.err}`}>这几行不是「名称: 值」的格式：{bad.join('；')}</div>}
        </div>
      </div>
      {args.length > 0 && (
        <div className={f.cmd}>
          <div>会加上的参数</div>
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
