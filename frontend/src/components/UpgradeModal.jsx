
import React, { useEffect, useRef } from 'react';
import './UpgradeModal.css';

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const features = [
  {
    title: 'AI route optimization',
    description:
      'Voyage planning powered by the Qwen2.5 engine.',
  },
  {
    title: 'Satellite AIS & weather',
    description:
      'Live vessel positions and meteorological feeds.',
  },
  {
    title: 'Carbon analytics',
    description:
      'Emissions reporting and compliance forecasting.',
  },
  {
    title: 'Enterprise security',
    description:
      'Role-based access control and priority support.',
  },
];

export default function UpgradeModal({
  isOpen,
  onClose,
  companyName,
  onConfirm,
}) {
  const panelRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const pressedOnBackdrop = useRef(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;

    const previouslyFocused = document.activeElement;
    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = 'hidden';
    panelRef.current?.focus();

    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }

      if (e.key !== 'Tab' || !panelRef.current) return;

      const items = Array.from(
        panelRef.current.querySelectorAll(FOCUSABLE)
      );

      if (!items.length) return;

      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;

      if (e.shiftKey &&
        (active === first || active === panelRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKey);

    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;

      if (
        previouslyFocused instanceof HTMLElement &&
        document.contains(previouslyFocused)
      ) {
        previouslyFocused.focus();
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      className="upgrade-backdrop"
      onMouseDown={(e) => {
        pressedOnBackdrop.current =
          e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (
          pressedOnBackdrop.current &&
          e.target === e.currentTarget
        ) {
          onClose();
        }
        pressedOnBackdrop.current = false;
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="upgrade-modal-title"
        tabIndex={-1}
        className="upgrade-panel"
      >
        <header className="upgrade-header">
          <div>
            <span className="upgrade-eyebrow">
              PLAN & BILLING
            </span>
            <h2 id="upgrade-modal-title">
              Upgrade your plan
            </h2>
            <p>
              Advanced maritime intelligence and
              operational visibility for{' '}
              <strong>{companyName}</strong>.
            </p>
          </div>

          <button
            type="button"
            className="upgrade-close"
            onClick={onClose}
            aria-label="Close upgrade dialog"
          >
            ×
          </button>
        </header>

        <div className="upgrade-section">
          <div className="section-heading">
            <h3>Enterprise capabilities</h3>
            <span>Included in your plan</span>
          </div>

          <div className="feature-grid">
            {features.map((feature) => (
              <div
                className="feature-item"
                key={feature.title}
              >
                <span
                  className="feature-check"
                  aria-hidden="true"
                >
                  ✓
                </span>
                <div>
                  <h4>{feature.title}</h4>
                  <p>{feature.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <section className="billing-summary">
          <div className="billing-details">
            <span className="billing-label">
              SUBSCRIPTION
            </span>
            <strong>Enterprise Premium</strong>
            <span className="billing-note">
              Secure checkout · Demo payment method
            </span>
          </div>

          <div className="billing-price">
            <strong>$499</strong>
            <span>/ month</span>
          </div>
        </section>

        <footer className="upgrade-footer">
          <button
            type="button"
            className="button-secondary"
            onClick={onClose}
          >
            Cancel
          </button>

          <button
            type="button"
            className="button-primary"
            onClick={onConfirm}
          >
            Confirm subscription
            <span aria-hidden="true">→</span>
          </button>
        </footer>

        <p className="upgrade-trust">
          Demo checkout · No payment will be processed
        </p>
      </div>
    </div>
  );
}
