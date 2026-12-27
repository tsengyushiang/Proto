import { updateAccount } from './services/accounts.ts'

/** For whoever runs the server, when the administrator's password is lost: there is no other way. */
const [name, password] = process.argv.slice(2)
if (!name || !password) {
  console.error('Use: node server/reset-password.ts <name> <new password>')
  process.exit(1)
}
try {
  updateAccount(name, { password })
  console.log(`New password set for ${name}`)
} catch (error) {
  console.error((error as Error).message)
  process.exit(1)
}
