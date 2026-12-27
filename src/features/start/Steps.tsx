import { useTranslation } from 'react-i18next'
import { CopyField } from '../../components/CopyField.tsx'
import { connectCommand, useSession } from '../account/session.ts'

/** How work flows between the user and an agent. */
export function Steps() {
  const { t } = useTranslation()
  const { token } = useSession()
  return (
    <ol className="steps">
      <li>
        <b>{t('start.connect')}</b>
        <CopyField text={connectCommand(token)} />
      </li>
      <li>
        <b>{t('start.build')}</b>
        <CopyField text={t('start.buildRequest')} />
      </li>
      <li>
        <b>{t('start.review')}</b>
        <p className="muted">{t('start.reviewHint')}</p>
      </li>
    </ol>
  )
}
