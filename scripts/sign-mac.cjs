const { signAsync } = require('@electron/osx-sign')

// macOS only accepts an update that matches the identity of the installed app. Ad hoc builds change identity every time,
// so releases are signed with one self-made certificate. Without it, builds stay ad hoc and cannot update each other.
module.exports = options => {
  const identity = process.env.SIGNING_IDENTITY || '-'
  const keychain = process.env.SIGNING_KEYCHAIN
  return signAsync({ ...options, identity, keychain, identityValidation: false })
}
