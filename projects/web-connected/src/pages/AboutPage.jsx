import { BUILD_MARKER } from '../lib/buildInfo'

export default function AboutPage() {
  return (
    <div className="page-stack">
      <section className="content-card">
        <p className="eyebrow">QT33</p>
        <h2>About This App</h2>
        <p className="muted-copy">
          QT33 utility operations platform field teams na daily logs, maintenance, faults, reports, and
          secure web-mobile sync sathi design kela aahe.
        </p>
        <p className="muted-copy">{BUILD_MARKER}</p>
      </section>

      <section className="content-card">
        <h3>Support</h3>
        <p className="muted-copy">Email: qt33dlrerp@gmail.com</p>
        <p className="muted-copy">YouTube: https://youtube.com/@qt-unifiedsubstationerp</p>
      </section>

      <section className="content-card">
        <h3>Legal</h3>
        <p className="muted-copy">
          <a href="./privacy-policy.html" target="_blank" rel="noreferrer">
            Privacy Policy
          </a>{' '}
          |{' '}
          <a href="./terms-and-conditions.html" target="_blank" rel="noreferrer">
            Terms & Usage
          </a>{' '}
          |{' '}
          <a href="./support.html" target="_blank" rel="noreferrer">
            Support
          </a>{' '}
          |{' '}
          <a href="#/delete-account">Delete account</a>
        </p>
      </section>
    </div>
  )
}
