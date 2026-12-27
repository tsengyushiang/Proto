import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Preview } from '../../components/Preview.tsx'

/** A shared project for someone without an account: its screens, to be used, and nothing else. */
export function SharePage({ token }: { token: string }) {
  const { t } = useTranslation()
  // Undefined while it is asked for, null once the address is closed.
  const [page, setPage] = useState<string | null | undefined>(undefined)

  useEffect(() => {
    void fetch(`/api/shares/${encodeURIComponent(token)}`)
      .then(async (res) => (res.ok ? ((await res.json()) as { page: string }).page : null))
      .catch(() => null)
      .then(setPage)
  }, [token])

  if (page === undefined) return <p>{t('app.loading')}</p>
  if (page === null) return <p className="page muted">{t('errors.shareClosed')}</p>
  return (
    <main className="shared">
      <Preview path={page} revision={0} share={token} />
    </main>
  )
}
