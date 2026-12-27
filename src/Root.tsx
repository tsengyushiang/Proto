import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { App } from './App.tsx'
import { LoginPage } from './features/account/LoginPage.tsx'
import { SessionContext, type Me } from './features/account/session.ts'
import { SharePage } from './features/account/SharePage.tsx'
import { sharedIn } from './features/shell/address.ts'

interface Known {
  user: Me | null
  setup: boolean
  token?: string
}

/** What is shown depends on who looks: a shared project needs no account, all else does. */
export function Root() {
  const [shared, setShared] = useState(() => sharedIn(location.hash))
  useEffect(() => {
    const follow = () => setShared(sharedIn(location.hash))
    addEventListener('hashchange', follow)
    return () => removeEventListener('hashchange', follow)
  }, [])
  return shared ? <SharePage key={shared} token={shared} /> : <Account />
}

function Account() {
  const { t } = useTranslation()
  const [known, setKnown] = useState<Known | null>(null)
  const load = useCallback(async () => {
    const res = await fetch('/api/auth/me')
    if (res.ok) setKnown((await res.json()) as Known)
  }, [])
  useEffect(() => void load(), [load])

  if (!known) return <p>{t('app.loading')}</p>
  const { user, setup, token = '' } = known
  if (!user) return <LoginPage setup={setup} onDone={() => void load()} />
  return (
    <SessionContext value={{ user, token, setToken: (next) => setKnown({ ...known, token: next }) }}>
      <App />
    </SessionContext>
  )
}
