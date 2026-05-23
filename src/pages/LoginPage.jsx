import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { consumeAccountDeletionSuccessMessage } from '../lib/accountDeletion'
import { isLocalSqlMode, isOfflineLocalSingleUserProfile } from '../lib/runtimeConfig'
import { supabaseConfigError } from '../lib/supabase'
import { firebaseConfigError } from '../lib/firebase'
import { SIGNUP_MESSAGES } from '../lib/userLifecycle'
import Qt33OffsiteBrand from '../components/ui/Qt33OffsiteBrand'
import AppIcon from '../components/ui/AppIcon'

const SETUP_FLOW_STEPS = [
  { step: 1, label: 'Login' },
  { step: 2, label: 'Create Substation' },
  { step: 3, label: 'Add Masters' },
  { step: 4, label: 'Start Daily Entries' },
  { step: 5, label: 'Generate Reports / Print' },
]

const LOGIN_INTRO_CARDS = [
  {
    icon: 'overview',
    body:
      'आपले 33 KV substation चे daily records, interruptions, battery, maintenance, faults, charge handover आणि reports एकाच ठिकाणी maintain करण्यासाठी QT33.in तयार केले आहे.',
  },
  {
    icon: 'substation',
    step: 2,
    body:
      'Login केल्यानंतर सर्वात आधी Substation menu मध्ये जा आणि आपले substation create करा.',
  },
  {
    icon: 'masters',
    step: 3,
    body:
      'यानंतर Masters menu मध्ये Division, Sub Division, Feeder, Battery आणि Power Transformer create करा.',
  },
  {
    icon: 'dailyLog',
    step: 4,
    body:
      'Master data तयार झाल्यावर DLR, interruption, battery register, maintenance, fault records, feeder account, assets account आणि history register entries सुरू करा.',
  },
  {
    icon: 'reports',
    step: 5,
    body:
      'Entries save केल्यानंतर reports view, print आणि record review करणे सोपे होईल.',
  },
]

export default function LoginPage() {
  const {
    authBusy,
    recoveryMode,
    backendLabel,
    signIn,
    signUp,
    requestPasswordReset,
    resendVerificationEmail,
    updatePassword,
  } = useAuth()
  const [mode, setMode] = useState('login')
  const [status, setStatus] = useState(() => consumeAccountDeletionSuccessMessage())
  const [error, setError] = useState('')
  const [loginForm, setLoginForm] = useState({
    identifier: '',
    password: '',
  })
  const [signupForm, setSignupForm] = useState({
    fullName: '',
    username: '',
    phone: '',
    email: '',
    password: '',
    requestedRole: 'substation_admin',
  })
  const [forgotEmail, setForgotEmail] = useState('')
  const [verificationEmail, setVerificationEmail] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const runtimeConfigError = [firebaseConfigError, supabaseConfigError].filter(Boolean).join(' | ')

  const currentMode = recoveryMode ? 'recovery' : mode

  async function handleLoginSubmit(event) {
    event.preventDefault()
    setStatus('')
    setError('')

    try {
      await signIn(loginForm)
      setStatus('Login successful.')
    } catch (submitError) {
      setError(submitError.message)
    }
  }

  async function handleSignupSubmit(event) {
    event.preventDefault()
    setStatus('')
    setError('')

    const username = String(signupForm.username || '').trim().toLowerCase()
    if (!String(signupForm.fullName || '').trim()) {
      setError('Full name required aahe.')
      return
    }
    if (!username) {
      setError('Username required aahe.')
      return
    }
    if (!String(signupForm.phone || '').trim()) {
      setError('Phone number required aahe.')
      return
    }
    if (!String(signupForm.email || '').trim()) {
      setError('Email required aahe.')
      return
    }

    try {
      const result = await signUp({
        ...signupForm,
        username,
        email: String(signupForm.email || '').trim().toLowerCase(),
      })
      setStatus(result?.message || SIGNUP_MESSAGES.SUCCESS)
      setMode('login')
    } catch (submitError) {
      setError(submitError.message)
    }
  }

  async function handleForgotSubmit(event) {
    event.preventDefault()
    setStatus('')
    setError('')

    try {
      const result = await requestPasswordReset(forgotEmail)
      setStatus(
        isLocalSqlMode
          ? result?.message ||
              'Local recovery mode start zali. Ata navi password set kara.'
          : 'Password reset email pathavla aahe. Mail madhil link open karun navi password set kara.',
      )
    } catch (submitError) {
      setError(submitError.message)
    }
  }

  async function handleResendVerification(event) {
    event.preventDefault()
    setStatus('')
    setError('')
    try {
      const result = await resendVerificationEmail(verificationEmail)
      setStatus(result?.message || 'Verification email punha pathavla.')
    } catch (submitError) {
      setError(submitError.message)
    }
  }

  async function handleRecoverySubmit(event) {
    event.preventDefault()
    setStatus('')
    setError('')

    if (newPassword.length < 8) {
      setError('New password kamit kami 8 characters cha hava.')
      return
    }

    if (newPassword !== confirmPassword) {
      setError('Password ani confirm password same nahi.')
      return
    }

    try {
      await updatePassword(newPassword)
      setStatus('Password update zala. Ata navi password ne login kara.')
      setMode('login')
      setNewPassword('')
      setConfirmPassword('')
    } catch (submitError) {
      setError(submitError.message)
    }
  }

  return (
    <div className="auth-layout">
      <section className="auth-side-panel">
        <Qt33OffsiteBrand variant="login" />
        <p className="eyebrow">{backendLabel} Access Layer</p>
        {isOfflineLocalSingleUserProfile ? (
          <>
            <h1>QT33</h1>
            <p className="muted-copy">
              Local offline workspace — login screen connected mode sathi aahe.
            </p>
          </>
        ) : (
          <>
            <h1 className="login-intro-title">QT33.in — 33 KV Substation Record Management</h1>

            <div className="login-setup-steps" aria-label="Setup flow">
          {SETUP_FLOW_STEPS.map((item) => (
            <span key={item.step} className="login-setup-step-pill">
              <span className="login-setup-step-number">Step {item.step}</span>
              <span className="login-setup-step-label">{item.label}</span>
            </span>
          ))}
        </div>

        <div className="login-intro-slides" aria-label="QT33.in setup guide">
          {LOGIN_INTRO_CARDS.map((card, index) => (
            <article
              key={card.body.slice(0, 24)}
              className="login-intro-slide detail-card"
            >
              <header className="login-intro-slide-header">
                <span className="login-intro-slide-icon" aria-hidden="true">
                  <AppIcon name={card.icon} size={22} />
                </span>
                {card.step ? (
                  <span className="login-intro-step-badge">Step {card.step}</span>
                ) : (
                  <span className="login-intro-step-badge login-intro-step-badge--intro">
                    QT33.in
                  </span>
                )}
                <span className="login-intro-slide-index">
                  {index + 1} / {LOGIN_INTRO_CARDS.length}
                </span>
              </header>
              <p>{card.body}</p>
            </article>
          ))}
            </div>
          </>
        )}

      </section>

      <section className="auth-card">
        <div className="auth-tabs">
          <button
            type="button"
            className={
              currentMode === 'login' ? 'tab-button tab-active' : 'tab-button'
            }
            onClick={() => setMode('login')}
            disabled={authBusy || recoveryMode}
          >
            Login
          </button>
          <button
            type="button"
            className={
              currentMode === 'signup' ? 'tab-button tab-active' : 'tab-button'
            }
            onClick={() => setMode('signup')}
            disabled={authBusy || recoveryMode}
          >
            Signup
          </button>
          <button
            type="button"
            className={
              currentMode === 'forgot' ? 'tab-button tab-active' : 'tab-button'
            }
            onClick={() => setMode('forgot')}
            disabled={authBusy || recoveryMode}
          >
            Forgot
          </button>
        </div>

        {runtimeConfigError ? (
          <div className="callout warning-callout">
            <h2>Config required</h2>
            <p>{runtimeConfigError}</p>
          </div>
        ) : null}

        {status ? (
          <div className="callout success-callout">
            <p>{status}</p>
          </div>
        ) : null}

        {error ? (
          <div className="callout danger-callout">
            <p>{error}</p>
          </div>
        ) : null}

        {currentMode === 'login' ? (
          <form className="form-stack" onSubmit={handleLoginSubmit}>
            <div>
              <label htmlFor="login-identifier">Email / Username / User ID</label>
              <input
                id="login-identifier"
                type="text"
                value={loginForm.identifier}
                onChange={(event) =>
                  setLoginForm((current) => ({
                    ...current,
                    identifier: event.target.value,
                  }))
                }
                required
              />
            </div>
            <div>
              <label htmlFor="login-password">Password</label>
              <input
                id="login-password"
                type="password"
                value={loginForm.password}
                onChange={(event) =>
                  setLoginForm((current) => ({
                    ...current,
                    password: event.target.value,
                  }))
                }
                required
              />
            </div>
            <button type="submit" className="primary-button" disabled={authBusy}>
              {authBusy ? 'Signing in...' : 'Login'}
            </button>
            <div className="callout info-callout">
              <p>
                Email verify ani Main Admin approval zalyavarach dashboard access milto.
                Admin approve kele tar email verify na asla tari login shakya.
              </p>
            </div>

            <div>
              <label htmlFor="resend-verification-email">Resend verification email</label>
              <div className="inline-actions">
                <input
                  id="resend-verification-email"
                  type="email"
                  value={verificationEmail}
                  onChange={(event) => setVerificationEmail(event.target.value)}
                  placeholder="Email for verification"
                />
                <button type="button" className="ghost-light-button" onClick={handleResendVerification}>
                  Resend
                </button>
              </div>
            </div>
          </form>
        ) : null}

        {currentMode === 'signup' ? (
          <form className="form-stack" onSubmit={handleSignupSubmit}>
            <div>
              <label htmlFor="signup-name">Full name</label>
              <input
                id="signup-name"
                type="text"
                value={signupForm.fullName}
                onChange={(event) =>
                  setSignupForm((current) => ({
                    ...current,
                    fullName: event.target.value,
                  }))
                }
                required
              />
            </div>
            <div>
              <label htmlFor="signup-username">Username</label>
              <input
                id="signup-username"
                type="text"
                value={signupForm.username}
                onChange={(event) =>
                  setSignupForm((current) => ({
                    ...current,
                    username: event.target.value,
                  }))
                }
                autoComplete="username"
                required
              />
            </div>
            <div>
              <label htmlFor="signup-phone">Phone</label>
              <input
                id="signup-phone"
                type="tel"
                value={signupForm.phone}
                onChange={(event) =>
                  setSignupForm((current) => ({
                    ...current,
                    phone: event.target.value,
                  }))
                }
                required
              />
            </div>
            <div>
              <label htmlFor="signup-email">Email</label>
              <input
                id="signup-email"
                type="email"
                value={signupForm.email}
                onChange={(event) =>
                  setSignupForm((current) => ({
                    ...current,
                    email: event.target.value,
                  }))
                }
                required
              />
            </div>
            <div>
              <label htmlFor="signup-password">Password</label>
              <input
                id="signup-password"
                type="password"
                value={signupForm.password}
                onChange={(event) =>
                  setSignupForm((current) => ({
                    ...current,
                    password: event.target.value,
                  }))
                }
                minLength={8}
                required
              />
            </div>
            <button type="submit" className="primary-button" disabled={authBusy}>
              {authBusy ? 'Creating request...' : 'Create account request'}
            </button>
            <div className="callout info-callout">
              <p>
                Public signup madhye fakta Substation Admin role allowed aahe.
                Account request submit zalyanantar Main Admin approval lagel.
                Verification email na milalyas spam folder check kara kiwa Main Admin la contact kara.
              </p>
            </div>
          </form>
        ) : null}

        {currentMode === 'forgot' ? (
          <form className="form-stack" onSubmit={handleForgotSubmit}>
            <div>
              <label htmlFor="forgot-email">Email</label>
              <input
                id="forgot-email"
                type="email"
                value={forgotEmail}
                onChange={(event) => setForgotEmail(event.target.value)}
                required
              />
            </div>
            <button type="submit" className="primary-button" disabled={authBusy}>
              {authBusy ? 'Sending...' : 'Send reset email'}
            </button>
          </form>
        ) : null}

        {currentMode === 'recovery' ? (
          <form className="form-stack" onSubmit={handleRecoverySubmit}>
            <div>
              <label htmlFor="new-password">New password</label>
              <input
                id="new-password"
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                minLength={8}
                required
              />
            </div>
            <div>
              <label htmlFor="confirm-password">Confirm password</label>
              <input
                id="confirm-password"
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                minLength={8}
                required
              />
            </div>
            <button type="submit" className="primary-button" disabled={authBusy}>
              {authBusy ? 'Updating...' : 'Update password'}
            </button>
          </form>
        ) : null}

        <p className="auth-footer-links muted-copy">
          <Link to="/">Home</Link>
          {' · '}
          <Link to="/about">About</Link>
          {' · '}
          <Link to="/features">Features</Link>
          {' · '}
          <Link to="/faq">FAQ</Link>
          {' · '}
          <Link to="/privacy-policy">Privacy Policy</Link>
          {' · '}
          <Link to="/terms">Terms</Link>
          {' · '}
          <Link to="/delete-account">Delete account</Link>
        </p>
      </section>
    </div>
  )
}
