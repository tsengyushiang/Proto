import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Dialog } from '../../components/Dialog.tsx'
import { useRequest } from './request.ts'
import type { Me } from './session.ts'

type Listed = Me & { disabled: boolean }

/** For the administrator: who has an account, and who may change the design system. */
export function UsersDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const [users, setUsers] = useState<Listed[]>([])
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  /** Whose password is being set, and to what. */
  const [reset, setReset] = useState<{ name: string; password: string } | null>(null)
  const { request, error } = useRequest()

  const send = async (path: string, body?: object) => {
    const list = await request<Listed[]>(path, body)
    if (list) setUsers(list)
    return !!list
  }
  // Read once, when the window opens.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void send('auth/users'), [])
  const change = (user: string, input: object) => send(`auth/users/${encodeURIComponent(user)}`, input)

  return (
    <Dialog title={t('account.users')} onClose={onClose}>
      <table className="users">
        <thead>
          <tr>
            <th>{t('account.name')}</th>
            <th>{t('account.canSystem')}</th>
            <th>{t('account.enabled')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <tr key={user.name}>
              <td>{user.name}</td>
              <td>
                <input
                  type="checkbox"
                  aria-label={`${t('account.canSystem')} ${user.name}`}
                  checked={user.admin || user.system}
                  disabled={user.admin}
                  onChange={(e) => void change(user.name, { system: e.target.checked })}
                />
              </td>
              <td>
                <input
                  type="checkbox"
                  aria-label={`${t('account.enabled')} ${user.name}`}
                  checked={!user.disabled}
                  disabled={user.admin}
                  onChange={(e) => void change(user.name, { disabled: !e.target.checked })}
                />
              </td>
              <td>
                {!user.admin && (
                  <button className="ghost" onClick={() => setReset({ name: user.name, password: '' })}>
                    {t('account.resetPassword')}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {reset && (
        <form
          className="row"
          onSubmit={async (e) => {
            e.preventDefault()
            if (await change(reset.name, { password: reset.password })) setReset(null)
          }}
        >
          <input
            className="grow"
            type="password"
            autoComplete="new-password"
            aria-label={`${t('account.newPassword')} ${reset.name}`}
            placeholder={`${t('account.newPassword')} (${reset.name})`}
            required
            autoFocus
            value={reset.password}
            onChange={(e) => setReset({ ...reset, password: e.target.value })}
          />
          <button>{t('account.resetPassword')}</button>
        </form>
      )}
      <form
        className="row"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!(await send('auth/users', { name, password }))) return
          setName('')
          setPassword('')
        }}
      >
        <input
          className="grow"
          autoComplete="off"
          autoCapitalize="none"
          aria-label={t('account.name')}
          placeholder={t('account.name')}
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          className="grow"
          type="password"
          autoComplete="new-password"
          aria-label={t('account.password')}
          placeholder={t('account.password')}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <button className="primary">{t('account.add')}</button>
      </form>
      {error && (
        <p className="failed" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  )
}
