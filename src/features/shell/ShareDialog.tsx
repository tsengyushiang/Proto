import { useTranslation } from 'react-i18next'
import type { State } from '../../../shared/types.ts'
import type { Act } from '../../api/types.ts'
import { CopyField } from '../../components/CopyField.tsx'
import { Dialog } from '../../components/Dialog.tsx'
import { Icon } from '../../components/Icon.tsx'
import { shareHref } from './address.ts'

/** Hands the project on: the files to deliver, or an address anyone can open. */
export function ShareDialog({ state, act, onClose }: { state: State; act: Act; onClose: () => void }) {
  const { t } = useTranslation()
  const { name, share } = state
  return (
    <Dialog title={t('app.share')} onClose={onClose}>
      <a className="button" href={`/api/download?project=${encodeURIComponent(name)}`} download>
        <Icon name="download" />
        {t('app.download')}
      </a>
      <p>
        <b>{t('app.shareLink')}</b>
      </p>
      {share ? (
        <>
          <CopyField text={`${location.origin}/${shareHref(share)}`} />
          <div className="row">
            <button onClick={() => void act('create_share')}>{t('app.shareRenew')}</button>
            <button className="danger" onClick={() => void act('remove_share')}>
              {t('app.shareClose')}
            </button>
          </div>
        </>
      ) : (
        <button className="primary" onClick={() => void act('create_share')}>
          {t('app.shareOpen')}
        </button>
      )}
    </Dialog>
  )
}
