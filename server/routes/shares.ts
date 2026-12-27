import path from 'node:path'
import { Router } from 'express'
import { AppError } from '../lib/errors.ts'
import { shareAt } from '../services/accounts.ts'
import { readMap } from '../services/map.ts'
import { screenNames, screenPath } from '../services/screens.ts'
import { asUser, userDir } from '../services/user.ts'
import { listProjects } from '../services/workspace.ts'

/** For people without an account: where the demo of a shared project begins. */
export const sharesRouter = Router()

sharesRouter.get('/:token', (req, res) => {
  const share = shareAt(String(req.params.token))
  if (!share) throw new AppError('shareClosed', {}, 404)
  asUser(share.owner, () => {
    if (!listProjects().includes(share.project)) throw new AppError('shareClosed', {}, 404)
    const root = path.join(userDir(), share.project)
    const screens = screenNames(root)
    const { start } = readMap(root)
    res.json({ page: screenPath(screens.includes(start) ? start : screens[0]) })
  })
})
