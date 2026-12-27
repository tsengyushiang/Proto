import { createContext, useContext } from 'react'

export interface Me {
  name: string
  admin: boolean
  system: boolean
}

export interface Session {
  user: Me
  /** What this person's agents send. */
  token: string
  setToken: (token: string) => void
}

export const SessionContext = createContext<Session | null>(null)

export const useSession = () => useContext(SessionContext)!

/** The command that connects an agent, as this person. */
export const connectCommand = (token: string) =>
  `claude mcp add --transport http proto ${location.origin}/mcp --header "Authorization: Bearer ${token}"`
