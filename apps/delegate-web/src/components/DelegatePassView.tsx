'use client';

import { useDelegatePass } from '../hooks/useDelegatePass';
import { formatSchoolTime, resolveSchoolTimeZone } from '../lib/dateDisplay';
import { isTerminalNoQr, outcomeCopy } from '../lib/outcomes';
import { NoServiceWorker } from './NoServiceWorker';
import { OutcomePanel } from './OutcomePanel';
import { QrDisplay } from './QrDisplay';
import { ScreenStateBanner } from './ScreenStateBanner';

export function DelegatePassView(props: { claimToken: string }) {
  const {
    snapshot,
    loading,
    offline,
    error,
    stale,
    screenState,
    modeBanner,
    resolvedMode,
    refresh,
    approveAccess,
  } = useDelegatePass(props.claimToken);

  const outcome = snapshot?.outcome ?? null;
  const showQr =
    outcome === 'eligible' &&
    Boolean(snapshot?.presentation) &&
    !offline &&
    !loading &&
    !isTerminalNoQr(outcome);

  /** P2-012: approve-before-mint — show possession CTA when eligible but no live QR yet. */
  const showApproveBeforeMint =
    outcome === 'eligible' &&
    !snapshot?.presentation &&
    !snapshot?.accessApproved &&
    !offline &&
    !loading;

  const modeTitle =
    resolvedMode === 'cloud'
      ? 'Live cloud'
      : resolvedMode === 'synthetic'
        ? 'SYNTHETIC'
        : 'API mode';

  return (
    <main className="pass" data-testid="delegate-pass">
      <NoServiceWorker />
      <header className="pass__header">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          className="pass__logo"
          src="/rideguard-kit-logo.png"
          alt="RideGuard Kit"
          height={40}
        />
        <div className="pass__school">
          {snapshot?.schoolName ?? 'RideGuard'}
        </div>
      </header>

      {modeBanner ? (
        <div className="banner banner--info" data-testid="api-mode-banner" role="note">
          <strong>{modeTitle}</strong>
          <div>{modeBanner}</div>
        </div>
      ) : null}

      <ScreenStateBanner
        state={screenState}
        detail={error}
        onRefresh={() => void refresh()}
      />

      {loading && !snapshot ? (
        <div className="pass__loading" data-testid="pass-loading">
          Updating pass…
        </div>
      ) : null}

      {outcome ? <OutcomePanel outcome={outcome} windowLabel={snapshot?.windowLabel} /> : null}

      {snapshot && outcome === 'eligible' ? (
        <section className="pass__meta" aria-label="Pickup window">
          <div>
            <span className="label">Permitted window</span>
            <div>{snapshot.windowLabel}</div>
          </div>
          <p className="instructions">{snapshot.instructions}</p>
        </section>
      ) : null}

      {showApproveBeforeMint ? (
        <section className="pass__approve" aria-label="Confirm possession">
          <p className="hint">
            Confirm possession to mint a short-lived live QR. Minting is blocked until this step
            succeeds (P2-012).
          </p>
          <button
            type="button"
            className="btn btn--secondary"
            data-testid="approve-access"
            onClick={() => void approveAccess()}
          >
            Confirm possession (demo access step)
          </button>
        </section>
      ) : null}

      {showQr && snapshot?.presentation ? (
        <section className="pass__qr" aria-label="Presentation QR">
          <QrDisplay
            opaqueToken={snapshot.presentation.opaqueToken}
            dimmed={stale || offline}
          />
          <p className="hint">
            Renews automatically
            {snapshot.presentation.mockMint
              ? ' (labeled SYNTHETIC mock mint)'
              : ' (live cloud mint)'}
            {' · '}expires {formatSchoolTime(
              snapshot.presentation.expiresAt,
              resolveSchoolTimeZone(snapshot.timezone).timeZone,
            )}
          </p>
          {snapshot.accessApproved ? (
            <p className="child-label" data-testid="child-label">
              Child: {snapshot.childLabel}
            </p>
          ) : (
            <button
              type="button"
              className="btn btn--secondary"
              data-testid="approve-access"
              onClick={() => void approveAccess()}
            >
              Confirm possession (demo access step)
            </button>
          )}
        </section>
      ) : null}

      {outcome && isTerminalNoQr(outcome) ? (
        <section className="pass__contact">
          <p className="hint">
            Contact instructions: call the school office or the guardian who sent this link.
            SMS delivery status is not identity verification.
          </p>
        </section>
      ) : null}

      {snapshot?.apiGaps?.length ? (
        <details className="gaps" data-testid="api-gaps">
          <summary>API surfaces & gaps (dev)</summary>
          <ul>
            {snapshot.apiGaps.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        </details>
      ) : null}

      <footer className="pass__footer">
        <p>Fictional — synthetic demo data. Not production. Not Enhanced/G1 ready. No real SMS.</p>
        <p className="hint">
          Simulated SMS link path. Referrer-Policy: no-referrer. Service workers forbidden on
          token routes. Screenshot after expiry must not remain scannable.
        </p>
        {outcome === 'eligible' && outcomeCopy(outcome).showQr === false ? null : null}
      </footer>
    </main>
  );
}
