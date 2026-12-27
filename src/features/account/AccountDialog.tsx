import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CopyField } from '../../components/CopyField.tsx'
import { Dialog } from '../../components/Dialog.tsx'
import { useFeedback } from '../../components/feedback.ts'
import { useRequest } from './request.ts'
import { connectCommand, useSession } from './session.ts'

/** One's own password and the token agents connect with. */
export function AccountDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const { token, setToken } = useSession()
  const { notify, confirm } = useFeedback()
  const [old, setOld] = useState('')
  const [password, setPassword] = useState('')
  const { request, error } = useRequest()

  return (
    <Dialog title={t('account.settings')} onClose={onClose}>
      <p>
        <b>{t('account.agent')}</b>
      </p>
      <CopyField text={connectCommand(token)} />
      <button
        onClick={async () => {
          if (!(await confirm(t('account.renewAsk'), t('account.renew')))) return
          const done = await request<{ token: string }>('auth/token', {})
          if (done) setToken(done.token)
        }}
      >
        {t('account.renew')}
      </button>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          const done = await request<{ token: string }>('auth/password', { old, password })
          if (!done) return
          setToken(done.token)
          setOld('')
          setPassword('')
          notify(t('account.changed'))
        }}
      >
        <p>
          <b>{t('account.changePassword')}</b>
        </p>
        <input
          type="password"
          autoComplete="current-password"
          aria-label={t('account.oldPassword')}
          placeholder={t('account.oldPassword')}
          required
          value={old}
          onChange={(e) => setOld(e.target.value)}
        />
        <input
          type="password"
          autoComplete="new-password"
          aria-label={t('account.newPassword')}
          placeholder={t('account.newPassword')}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <button>{t('account.changePassword')}</button>
      </form>
      {error && (
        <p className="failed" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  )
}
