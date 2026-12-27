import os from 'node:os'
import path from 'node:path'

const port = Number(process.env.PORT ?? 4310)
const dataDir = process.env.DATA_DIR ?? path.join(os.homedir(), '.proto', 'projects')
const publicUrl = process.env.PUBLIC_URL?.replace(/\/+$/, '')
const allowedHosts = process.env.ALLOWED_HOSTS?.split(',') ?? [`127.0.0.1:${port}`, `localhost:${port}`]

/** Every environment setting is read here and nowhere else. */
export const config = {
  port,
  host: process.env.HOST ?? '127.0.0.1',
  /** The host of PUBLIC_URL is always one of them. */
  allowedHosts: publicUrl ? [new URL(publicUrl).host, ...allowedHosts] : allowedHosts,
  /** Where people and agents reach the server, as behind a domain with HTTPS. */
  publicUrl: publicUrl ?? `http://${allowedHosts[0]}`,
  /** Projects are named folders inside it. */
  dataDir,
  /** The design system shared by all projects. Hidden, so it is never taken for a project. */
  systemDir: process.env.DATA_DIR ? path.join(dataDir, '.system') : path.join(os.homedir(), '.proto', 'system'),
  /** The project whose design wins when the system is first put together. */
  seedProject: process.env.SEED_PROJECT ?? '',
  distDir: path.resolve(import.meta.dirname, '../dist'),
}
