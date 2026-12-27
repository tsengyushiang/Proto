import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Logo } from '../shell/Logo.tsx'
import { useRequest } from './request.ts'

/** Logging in; on a server without accounts, making the first one. */
export function LoginPage({ setup, onDone }: { setup: boolean; onDone: () => void }) {
  const { t } = useTranslation()
  const id = useId()
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const { request, error } = useRequest()

  return (
    <main className="login">
      <Logo />
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          if (await request(setup ? 'auth/setup' : 'auth/login', { name, password })) onDone()
        }}
      >
        {setup && <b>{t('account.setup')}</b>}
        <label htmlFor={`${id}name`}>{t('account.name')}</label>
        <input
          id={`${id}name`}
          autoComplete="username"
          autoCapitalize="none"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <label htmlFor={`${id}password`}>{t('account.password')}</label>
        <input
          id={`${id}password`}
          type="password"
          autoComplete={setup ? 'new-password' : 'current-password'}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && (
          <p className="failed" role="alert">
            {error}
          </p>
        )}
        <button className="primary">{t(setup ? 'account.create' : 'account.login')}</button>
      </form>
    </main>
  )
}
