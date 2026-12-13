import { maskQuery } from '../../../core/args/display';
import { useActions, useApp } from '../../../store/context';
import { Button } from '../../components/controls';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import f from '../../components/Modal.module.css';
import s from './QueuePage.module.css';

const when = (ms: number) =>
  new Date(ms).toLocaleString('zh-CN', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

/** round6 D1: one seen-before source at a time. Skipping is the default: Enter, Esc and closing all skip. */
export function SeenModal() {
  const id = useApp((a) => a.seenQueue[0]);
  const t = useApp((a) => (id ? a.tasks[id] : undefined));
  const left = useApp((a) => a.seenQueue.length - 1);
  const { skipSeen, skipAllSeen, downloadAgain } = useActions();
  if (!id || !t?.seen) return null;
  const { past } = t.seen;
  const skip = () => skipSeen(id);

  return (
    <Modal
      title="这个视频下载过了"
      sub="默认跳过，不会重复下载"
      width={500}
      onClose={skip}
      foot={
        <>
          <span className={s.grow} />
          {left > 0 && (
            <Button variant="soft" onClick={skipAllSeen}>
              全部跳过
            </Button>
          )}
          <Button variant="soft" onClick={() => downloadAgain(id)}>
            <Icon name="retry" />
            重新下载
          </Button>
          <Button autoFocus onClick={skip}>
            跳过
          </Button>
        </>
      }
    >
      <div className={s.seen}>
        <b>{past.title ?? t.meta.title ?? maskQuery(t.url)}</b>
        <span>{when(past.finishedAt)} 下载完成</span>
      </div>
      <div className={s.kv}>
        <span>文件</span>
        <code title={past.filePath ?? undefined}>{past.filePath ?? '—'}</code>
        <span>链接</span>
        <span className={s.src} title={t.url}>
          {maskQuery(t.url)}
        </span>
      </div>
      <div className={f.fh}>按历史记录判断：同一个链接（忽略 ? 后面的参数），或者同一个平台的同一个视频 ID。重新下载会覆盖同名文件。</div>
      {left > 0 && (
        <div className={`${f.fh} ${s.more}`} style={{ marginTop: 10 }}>
          <Icon name="clock" />
          还有 {left} 个下载过的链接
        </div>
      )}
    </Modal>
  );
}
