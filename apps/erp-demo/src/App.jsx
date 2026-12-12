import { useEffect, useState } from 'react';
import './style.css';

const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:5000/api/v1';
const CONSENT_KEY = 'erp-demo-tracking-consent';
const IDENTITY_KEY = 'erp-demo-tracking-identifiers';
const WITHDRAWAL_KEY = 'erp-demo-tracking-withdrawal';
const SUCCESS =
  'Thank you for your interest. Your demo request has been received. Our team will review your enquiry and contact you to discuss a product walkthrough.';

function storedConsent() {
  try {
    const value = localStorage.getItem(CONSENT_KEY);
    return value === 'accepted' || value === 'rejected' ? value : null;
  } catch {
    return null;
  }
}

function getTrackingIdentity() {
  try {
    if (storedConsent() !== 'accepted') return null;
    const now = Date.now();
    const previous = JSON.parse(localStorage.getItem(IDENTITY_KEY) || 'null');
    const retainedVisitor =
      previous?.visitorId && previous.proof && now - previous.createdAt < 90 * 24 * 60 * 60 * 1000;
    const visitorId = retainedVisitor ? previous.visitorId : crypto.randomUUID();
    const proof = retainedVisitor ? previous.proof : proofToken();
    const sessionId =
      previous?.sessionId && now - previous.lastSeenAt < 30 * 60 * 1000
        ? previous.sessionId
        : crypto.randomUUID();
    const identity = {
      visitorId,
      proof,
      sessionId,
      createdAt: retainedVisitor ? previous.createdAt : now,
      lastSeenAt: now,
      registeredAt: retainedVisitor ? previous.registeredAt : null,
    };
    localStorage.setItem(IDENTITY_KEY, JSON.stringify(identity));
    return identity;
  } catch {
    return null;
  }
}

function proofToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/gu, '-').replace(/\//gu, '_').replace(/=+$/gu, '');
}

async function consentRequest(action, identity) {
  const response = await fetch(`${API_BASE}/website/consent`, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ action, visitorId: identity.visitorId, proof: identity.proof }),
  });
  if (!response.ok) throw new Error('The privacy choice could not be saved. Please try again.');
}

async function ensureConsentRegistered(identity) {
  if (identity.registeredAt) return identity;
  await consentRequest('grant', identity);
  const registered = { ...identity, registeredAt: Date.now() };
  try {
    localStorage.setItem(IDENTITY_KEY, JSON.stringify(registered));
  } catch {
    return null;
  }
  return registered;
}

async function recordEvent(type) {
  let identity = getTrackingIdentity();
  if (!identity) return;
  try {
    identity = await ensureConsentRegistered(identity);
    if (!identity) return;
    await fetch(`${API_BASE}/website/events`, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        type,
        eventId: crypto.randomUUID(),
        visitorId: identity.visitorId,
        sessionId: identity.sessionId,
        proof: identity.proof,
        consent: true,
      }),
    });
  } catch {
    // Optional tracking must never interfere with product discovery or an enquiry.
  }
}

function ConsentNotice({ choice, onChoose, onWithdraw, busy, error }) {
  if (choice === 'accepted')
    return (
      <button className="privacy-link" type="button" onClick={onWithdraw} disabled={busy}>
        Withdraw optional tracking consent
      </button>
    );
  if (choice === 'rejected')
    return (
      <>
        <button
          className="privacy-link"
          type="button"
          onClick={() => onChoose('accepted')}
          disabled={busy}
        >
          Allow optional tracking
        </button>
        {error && (
          <p role="alert" className="consent-error">
            {error}
          </p>
        )}
      </>
    );
  return (
    <aside className="consent-panel" aria-label="Optional website analytics">
      <div>
        <strong>Your privacy choices</strong>
        <p>
          Optional first-party analytics help us understand which product information is useful.
          Demo requests work either way. No fingerprinting or third-party tracking.
        </p>
      </div>
      <div className="consent-actions">
        <button
          className="button button-secondary"
          type="button"
          onClick={() => onChoose('rejected')}
          disabled={busy}
        >
          Reject optional tracking
        </button>
        <button
          className="button button-gold"
          type="button"
          onClick={() => onChoose('accepted')}
          disabled={busy}
        >
          Accept optional tracking
        </button>
      </div>
      {error && (
        <p role="alert" className="consent-error">
          {error}
        </p>
      )}
    </aside>
  );
}

function DemoForm({ consent }) {
  const [state, setState] = useState('idle');
  const [error, setError] = useState('');
  const [submissionId, setSubmissionId] = useState(() => crypto.randomUUID());
  async function submit(event) {
    event.preventDefault();
    const formElement = event.currentTarget;
    setState('loading');
    setError('');
    const form = new FormData(event.currentTarget);
    let identity = consent === 'accepted' ? getTrackingIdentity() : null;
    const payload = {
      submissionId,
      name: String(form.get('name') || '').trim(),
      businessEmail: String(form.get('email') || '').trim(),
      companyName: String(form.get('company') || '').trim(),
      phone: String(form.get('phone') || '').trim(),
      message: String(form.get('message') || '').trim(),
    };
    try {
      if (identity) {
        try {
          identity = await ensureConsentRegistered(identity);
        } catch {
          identity = null;
        }
      }
      const tracking = identity
        ? {
            trackingConsent: true,
            visitorId: identity.visitorId,
            sessionId: identity.sessionId,
            visitorProof: identity.proof,
          }
        : { trackingConsent: false };
      const response = await fetch(`${API_BASE}/demo-enquiries`, {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ ...payload, ...tracking }),
      });
      if (!response.ok)
        throw new Error(
          response.status === 429
            ? 'Too many requests were sent from this connection. Please try again later.'
            : 'We could not send your request. Please check your details and try again.',
        );
      const result = await response.json();
      if (result?.data?.accepted !== true)
        throw new Error('We could not confirm your request. Please try again.');
      setState('success');
      formElement.reset();
      setSubmissionId(crypto.randomUUID());
    } catch (submitError) {
      setError(
        submitError instanceof TypeError
          ? 'We could not reach the demo request service. Please try again in a moment.'
          : submitError.message,
      );
      setState('error');
    }
  }
  return (
    <section className="demo-card" id="request-demo" aria-labelledby="demo-heading">
      <p className="form-kicker">A personalized product walkthrough</p>
      <h2 id="demo-heading">See the details that keep your business moving.</h2>
      {state === 'success' ? (
        <div className="success-panel" role="status">
          <span className="success-mark" aria-hidden="true">
            ✓
          </span>
          <p>{SUCCESS}</p>
          <button type="button" className="text-button" onClick={() => setState('idle')}>
            Send another request
          </button>
        </div>
      ) : (
        <form className="demo-form" onSubmit={submit}>
          <label>
            Your name
            <input name="name" autoComplete="name" maxLength="200" required />
          </label>
          <label>
            Business email
            <input name="email" type="email" autoComplete="email" maxLength="320" required />
          </label>
          <label>
            Store or company name
            <input name="company" autoComplete="organization" maxLength="200" required />
          </label>
          <label>
            Phone <span className="optional">Optional</span>
            <input name="phone" type="tel" autoComplete="tel" maxLength="50" />
          </label>
          <label>
            What would you like to explore? <span className="optional">Optional</span>
            <textarea name="message" rows="3" maxLength="1000" />
          </label>
          <p className="privacy-copy">
            Your details will be stored for authorized employee review and used to respond about a
            product walkthrough. A request does not create a CRM record or schedule an appointment.
            Optional website analytics is separate from this form.
          </p>
          {state === 'error' && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button
            className="button button-gold submit-button"
            type="submit"
            disabled={state === 'loading'}
          >
            {state === 'loading' ? 'Sending request…' : 'Request a Demo'}
          </button>
        </form>
      )}
    </section>
  );
}

function App() {
  const [initialConsent] = useState(storedConsent);
  const [consent, setConsent] = useState(initialConsent);
  const [consentBusy, setConsentBusy] = useState(false);
  const [consentError, setConsentError] = useState('');
  useEffect(() => {
    if (initialConsent === 'accepted') void recordEvent('Homepage');
  }, [initialConsent]);
  useEffect(() => {
    try {
      const pending = JSON.parse(localStorage.getItem(WITHDRAWAL_KEY) || 'null');
      if (!pending) return;
      void consentRequest('withdraw', pending)
        .then(() => localStorage.removeItem(WITHDRAWAL_KEY))
        .catch(() => {});
    } catch {
      /* Continue without optional tracking when storage is unavailable. */
    }
  }, []);
  async function chooseConsent(value) {
    setConsentBusy(true);
    setConsentError('');
    try {
      if (value === 'accepted') {
        const now = Date.now();
        const identity = {
          visitorId: crypto.randomUUID(),
          sessionId: crypto.randomUUID(),
          proof: proofToken(),
          createdAt: now,
          lastSeenAt: now,
          registeredAt: null,
        };
        await consentRequest('grant', identity);
        identity.registeredAt = Date.now();
        localStorage.setItem(IDENTITY_KEY, JSON.stringify(identity));
      } else {
        localStorage.setItem(CONSENT_KEY, 'rejected');
        const identity = JSON.parse(localStorage.getItem(IDENTITY_KEY) || 'null');
        localStorage.removeItem(IDENTITY_KEY);
        if (identity?.visitorId && identity?.proof) {
          try {
            await consentRequest('withdraw', identity);
          } catch {
            localStorage.setItem(WITHDRAWAL_KEY, JSON.stringify(identity));
          }
        }
        setConsent('rejected');
        return;
      }
      localStorage.setItem(CONSENT_KEY, value);
      setConsent(value);
    } catch {
      setConsentError(
        'We could not save your tracking choice. Demo requests remain available without tracking.',
      );
    } finally {
      setConsentBusy(false);
    }
  }
  async function withdraw() {
    setConsentBusy(true);
    setConsentError('');
    try {
      const identity = JSON.parse(localStorage.getItem(IDENTITY_KEY) || 'null');
      localStorage.setItem(CONSENT_KEY, 'rejected');
      localStorage.removeItem(IDENTITY_KEY);
      setConsent('rejected');
      if (identity?.visitorId && identity?.proof) {
        try {
          await consentRequest('withdraw', identity);
          localStorage.removeItem(WITHDRAWAL_KEY);
        } catch (error) {
          localStorage.setItem(WITHDRAWAL_KEY, JSON.stringify(identity));
          setConsentError(error.message);
        }
      }
    } catch {
      setConsentError(
        'Tracking stopped in this browser, but the withdrawal could not be saved. Retry when connected.',
      );
    } finally {
      setConsentBusy(false);
    }
  }
  function explore() {
    void recordEvent('Product page');
  }
  return (
    <main>
      <header className="site-header">
        <a className="wordmark" href="#top" aria-label="Jewellery ERP home">
          <span className="wordmark-glyph" aria-hidden="true">
            J
          </span>
          <span>
            JEWELLERY
            <br />
            ERP
          </span>
        </a>
        <nav className="main-nav" aria-label="Main navigation">
          <a href="#features" onClick={explore}>
            Capabilities
          </a>
          <a href="#retail">For retailers</a>
          <a href="#approach">Our approach</a>
        </nav>
        <a className="button button-dark nav-cta" href="#request-demo">
          Request a Demo <span aria-hidden="true">↗</span>
        </a>
      </header>
      <section className="hero" id="top">
        <div className="hero-copy">
          <p className="overline">Software for jewellery retail</p>
          <h1>
            Know your stock.
            <br />
            <em>Serve your</em>
            <br />
            customers.
          </h1>
          <p className="hero-summary">
            Bring inventory, sales and customer details together with software shaped around the way
            jewellery businesses work.
          </p>
          <div className="hero-actions">
            <a className="button button-dark" href="#request-demo">
              Request a Demo <span aria-hidden="true">↗</span>
            </a>
            <a className="quiet-link" href="#features" onClick={explore}>
              Explore Features <span aria-hidden="true">↓</span>
            </a>
          </div>
          <div className="hero-caption">
            <span className="caption-line" />
            Built for the everyday precision of jewellery retail
          </div>
        </div>
        <div
          className="hero-art"
          role="img"
          aria-label="Abstract geometric study inspired by a jewellery setting"
        >
          <div className="art-frame">
            <div className="ring-outer" />
            <div className="ring-inner" />
            <div className="stone" />
            <div className="setting setting-one" />
            <div className="setting setting-two" />
            <div className="setting setting-three" />
            <div className="art-glint" />
          </div>
          <div className="art-label">
            <span>CRAFT / DETAIL</span>
            <span>01 — 04</span>
          </div>
        </div>
      </section>
      <div className="capability-ribbon" aria-label="Product capabilities">
        <span>Inventory &amp; stock</span>
        <i>·</i>
        <span>Sales &amp; billing</span>
        <i>·</i>
        <span>Product catalogues</span>
        <i>·</i>
        <span>Customer management</span>
        <i>·</i>
        <span>Business reporting</span>
      </div>
      <section className="feature-section" id="features">
        <div className="section-heading">
          <p className="overline">One clearer view of the work</p>
          <h2>
            The details behind
            <br />
            <em>every decision.</em>
          </h2>
          <p>
            Explore the everyday capabilities jewellery retailers need to keep products,
            transactions and customer relationships in view.
          </p>
        </div>
        <div className="feature-list">
          <article>
            <span className="feature-index">A</span>
            <div>
              <h3>Inventory &amp; stock</h3>
              <p>Keep a considered view of jewellery stock and inventory records.</p>
            </div>
            <span className="feature-rule" />
          </article>
          <article>
            <span className="feature-index">B</span>
            <div>
              <h3>Sales &amp; billing</h3>
              <p>Support the sales and billing work that happens across the counter.</p>
            </div>
            <span className="feature-rule" />
          </article>
          <article>
            <span className="feature-index">C</span>
            <div>
              <h3>Product catalogues</h3>
              <p>Organize product details into catalogues your team can work from.</p>
            </div>
            <span className="feature-rule" />
          </article>
          <article>
            <span className="feature-index">D</span>
            <div>
              <h3>Customer management</h3>
              <p>Bring customer information into the same working picture.</p>
            </div>
            <span className="feature-rule" />
          </article>
          <article>
            <span className="feature-index">E</span>
            <div>
              <h3>Business reporting</h3>
              <p>Review the business information that helps you make the next call.</p>
            </div>
            <span className="feature-rule" />
          </article>
        </div>
      </section>
      <section className="retail-section" id="retail">
        <div className="retail-art" aria-hidden="true">
          <div className="retail-diamond" />
          <div className="retail-orbit" />
        </div>
        <div>
          <p className="overline">Made for jewellery retailers</p>
          <h2>
            More considered
            <br />
            from <em>counter to back office.</em>
          </h2>
          <p>
            Everyday retail work deserves software that understands the value of accurate details.
            Take a closer look at the product with your own business in mind.
          </p>
          <a className="quiet-link" href="#request-demo">
            Talk through your needs <span aria-hidden="true">↗</span>
          </a>
        </div>
      </section>
      <section className="closing-section" id="approach">
        <p className="overline">Start with a conversation</p>
        <h2>
          A walkthrough, shaped
          <br />
          around <em>your business.</em>
        </h2>
        <p>
          Tell us what you would like to explore. Our team will review your enquiry and contact you
          to discuss a product walkthrough.
        </p>
        <a className="button button-gold" href="#request-demo">
          Request a Demo <span aria-hidden="true">↗</span>
        </a>
      </section>
      <DemoForm consent={consent} />
      <footer className="site-footer">
        <a className="wordmark footer-brand" href="#top">
          <span className="wordmark-glyph" aria-hidden="true">
            J
          </span>
          <span>
            JEWELLERY
            <br />
            ERP
          </span>
        </a>
        <span>Software for jewellery businesses</span>
        <a href="#top">Back to top ↑</a>
        <small>
          Product capabilities shown here are presented for discovery. Ask our team to confirm how
          they apply to your business.
        </small>
      </footer>
      <ConsentNotice
        choice={consent}
        onChoose={chooseConsent}
        onWithdraw={withdraw}
        busy={consentBusy}
        error={consentError}
      />
    </main>
  );
}

export default App;
