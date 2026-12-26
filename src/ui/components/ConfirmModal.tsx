import { useT } from '../../i18n/react';
import { Button } from './controls';
import { Modal } from './Modal';

/** mock `confirmBox`: a narrow modal without a body. Focus starts on the safe answer. */
export function ConfirmModal({ title, sub, ok, danger, onOk, onClose }: {
  title: string;
  sub: string;
  ok: string;
  danger?: boolean;
  onOk(): void;
  onClose(): void;
}) {
  const { t } = useT();
  return (
    <Modal
      title={title}
      sub={sub}
      width={440}
      onClose={onClose}
      foot={
        <>
          <span style={{ flex: 1 }} />
          <Button variant="soft" autoFocus onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant={danger ? 'danger' : 'pb'}
            onClick={() => {
              onClose();
              onOk();
            }}
          >
            {ok}
          </Button>
        </>
      }
    />
  );
}
