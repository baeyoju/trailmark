import '../../landing_page/styles.css'

export default function LandingPage() {
  return (
    <>
      <div className="page-glow" aria-hidden="true"></div>
      <header className="site-header">
        <a className="brand" href="/" aria-label="Trailmark home">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" fill="none">
              <path d="M16 3.5 26.5 9.6v12.8L16 28.5 5.5 22.4V9.6L16 3.5Z" />
              <path d="M11 20.7V11.3h4.8a3.1 3.1 0 0 1 0 6.2H11m4.2 0 5 3.2" />
            </svg>
          </span>
          <span>trailmark<span className="brand-period">.</span></span>
        </a>
        <nav className="header-nav" aria-label="Main navigation">
          <a href="#how-it-works">How it works</a>
          <a href="#privacy">Privacy</a>
          <a className="nav-download" href="/downloads/trailmark-chromium.zip" download>
            Get the extension <span aria-hidden="true">↗</span>
          </a>
        </nav>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <div className="eyebrow"><span className="status-dot"></span> ORGANIZATION-MANAGED BROWSER ACTIVITY</div>
            <h1>Know the trail.<br /><span>Respect the boundaries.</span></h1>
            <p className="hero-description">
              Trailmark helps organizations understand browser activity on enrolled devices.
              The collector is transparent, policy-controlled, and built for Chrome and Microsoft Edge.
            </p>
            <div className="hero-actions">
              <a className="button button-primary" href="/downloads/trailmark-chromium.zip" download>
                <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M10 2.8v9.1m0 0 3.4-3.4M10 11.9 6.6 8.5M3.3 13v3.2h13.4V13" />
                </svg>
                Download for Chrome &amp; Edge
              </a>
              <a className="button button-secondary" href="#how-it-works">How to install <span aria-hidden="true">↓</span></a>
            </div>
            <p className="download-note"><span>ZIP</span> Chromium Manifest V3 <span className="note-divider">·</span> v2.0.0</p>
          </div>

          <div className="hero-art" aria-label="Illustration of browser activity being securely organized">
            <div className="orbit orbit-one"></div>
            <div className="orbit orbit-two"></div>
            <div className="orbit orbit-three"></div>
            <div className="orbit-core">
              <svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
                <path d="M16 3.5 26.5 9.6v12.8L16 28.5 5.5 22.4V9.6L16 3.5Z" />
                <path d="M11 20.7V11.3h4.8a3.1 3.1 0 0 1 0 6.2H11m4.2 0 5 3.2" />
              </svg>
            </div>
            <div className="activity-card card-search">
              <span className="card-icon search-icon" aria-hidden="true">⌕</span>
              <span><strong>Search activity</strong><small>Query capture is optional</small></span>
              <span className="card-check" aria-label="Included">✓</span>
            </div>
            <div className="activity-card card-page">
              <span className="card-icon page-icon" aria-hidden="true">↗</span>
              <span><strong>Page visits</strong><small>Top-level navigation only</small></span>
              <span className="card-check" aria-label="Included">✓</span>
            </div>
            <div className="art-caption"><span className="caption-line"></span> Clear signals. Configured controls.</div>
          </div>
        </section>

        <section className="trust-strip" aria-label="Product principles">
          <div><span className="trust-number">01</span><strong>IT managed</strong><span>Configured by your organization</span></div>
          <div><span className="trust-number">02</span><strong>Purpose limited</strong><span>Navigation metadata, not page content</span></div>
          <div><span className="trust-number">03</span><strong>Policy controlled</strong><span>Pause collection or exclude domains</span></div>
        </section>

        <section className="details-section" id="how-it-works">
          <div className="section-intro">
            <div className="eyebrow">GETTING STARTED</div>
            <h2>Simple to install.<br /><span>Set up by your IT team.</span></h2>
            <p>
              Download the Chromium package, extract it, then load the folder in your browser.
              For organization deployments, IT can install and configure the extension using browser policies.
            </p>
          </div>
          <div className="install-list">
            <article className="install-step">
              <span className="step-number">01</span>
              <div><h3>Download and extract</h3><p>Save the ZIP and extract its contents to a folder on your device.</p></div>
            </article>
            <article className="install-step">
              <span className="step-number">02</span>
              <div><h3>Load the extension</h3><p>Open <code>chrome://extensions</code> or <code>edge://extensions</code>, turn on Developer mode, and choose <strong>Load unpacked</strong>.</p></div>
            </article>
            <article className="install-step">
              <span className="step-number">03</span>
              <div><h3>Connect with your administrator</h3><p>Collection requires an organization-provisioned device token and API address. Don’t use a personal or unapproved server.</p></div>
            </article>
            <a className="text-download" href="/downloads/trailmark-chromium.zip" download>
              Download Chromium extension <span aria-hidden="true">↗</span>
            </a>
          </div>
        </section>

        <section className="privacy-section" id="privacy">
          <div className="privacy-heading">
            <div className="eyebrow">BUILT WITH BOUNDARIES</div>
            <h2>Activity data, not<br /><span>what’s on your screen.</span></h2>
          </div>
          <div className="privacy-content">
            <p>
              When enabled by your organization, Trailmark records top-level page visits and
              browser navigation details. Complete URLs may include paths, query parameters,
              or fragments, which can contain sensitive information.
            </p>
            <div className="privacy-grid">
              <div className="privacy-item"><span className="privacy-symbol">+</span><span>Top-level page URLs, title, browser, and visit time</span></div>
              <div className="privacy-item"><span className="privacy-symbol">+</span><span>Optional search-term capture, off by default</span></div>
              <div className="privacy-item"><span className="privacy-symbol privacy-minus">−</span><span>No keystrokes, passwords, form fields, or page contents</span></div>
              <div className="privacy-item"><span className="privacy-symbol privacy-minus">−</span><span>No subframe or in-page content collection</span></div>
            </div>
            <p className="privacy-footnote">
              Trailmark is intended for authorized, disclosed organizational use. Your organization
              is responsible for configuring collection, communicating its policies, and protecting
              access to recorded activity.
            </p>
          </div>
        </section>

        <section className="final-cta">
          <div><div className="eyebrow">CHROME + MICROSOFT EDGE</div><h2>Ready to get Trailmark?</h2></div>
          <a className="button button-primary" href="/downloads/trailmark-chromium.zip" download>
            <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M10 2.8v9.1m0 0 3.4-3.4M10 11.9 6.6 8.5M3.3 13v3.2h13.4V13" />
            </svg>
            Download extension ZIP
          </a>
        </section>
      </main>

      <footer className="site-footer">
        <a className="brand footer-brand" href="/" aria-label="Trailmark home">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" fill="none"><path d="M16 3.5 26.5 9.6v12.8L16 28.5 5.5 22.4V9.6L16 3.5Z" /><path d="M11 20.7V11.3h4.8a3.1 3.1 0 0 1 0 6.2H11m4.2 0 5 3.2" /></svg>
          </span>
          <span>trailmark<span className="brand-period">.</span></span>
        </a>
        <p>Browser activity, clearly managed.</p>
        <span className="footer-version">CHROMIUM · V2.0.0</span>
      </footer>
    </>
  )
}
