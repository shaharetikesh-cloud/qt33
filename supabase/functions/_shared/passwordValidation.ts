export function validatePasswordStrength(password: string) {
  const value = String(password || '')
  if (value.length < 8) {
    throw new Error('Password kamit kami 8 characters cha hava.')
  }
}
