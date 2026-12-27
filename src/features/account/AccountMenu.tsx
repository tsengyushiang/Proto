import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Menu } from '../../components/Menu.tsx'
import { AccountDialog } from './AccountDialog.tsx'
import { useSession } from './session.ts'
import { UsersDialog } from './UsersDialog.tsx'

export function AccountMenu() {
  const { t } = useTranslation()
  const { user } = useSession()
  const [open, setOpen] = useState<'account' | 'users' | null>(null)
  const close = () => setOpen(null)

  const logout = async () => {
    await fetch('/api/auth/logout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    // The next to log in here may be somebody else: they do not start on this page.
    history.replaceState(null, '', location.pathname)
    location.reload()
  }

  return (
    <>
      <Menu end title={t('account.title')} label={<>{user.name} ▾</>}>
        <button className="item" onClick={() => setOpen('account')}>
          {t('account.settings')}
        </button>
        {user.admin && (
          <button className="item" onClick={() => setOpen('users')}>
            {t('account.users')}
          </button>
        )}
        <button className="item" onClick={logout}>
          {t('account.logout')}
        </button>
      </Menu>
      {open === 'account' && <AccountDialog onClose={close} />}
      {open === 'users' && <UsersDialog onClose={close} />}
    </>
  )
}
