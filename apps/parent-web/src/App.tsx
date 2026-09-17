import type { ParentScreenState } from './lib/screenState.js';
import { ParentHeader } from './components/ParentHeader.js';
import { PrivacyFooter } from './components/PrivacyFooter.js';
import { ScreenStateBanner } from './components/ScreenStateBanner.js';
import { SignInPanel } from './components/SignInPanel.js';
import { TodayContent } from './components/TodayContent.js';
import { useTodayView } from './hooks/useTodayView.js';

export default function App() {
  const view = useTodayView();
  const showSignIn = !view.signedIn;

  return (
    <div className="app" data-testid="parent-today">
      <ParentHeader
        me={view.me}
        snapshot={view.snapshot}
        schoolId={view.schoolId}
        apiMode={view.apiMode}
        onSchoolChange={(id) => {
          view.setSchoolId(id);
          void view.refresh();
        }}
      />

      <ScreenStateBanner
        state={view.screenState}
        detail={view.error}
        onRefresh={() => void view.refresh()}
      />

      {showSignIn ? (
        <main className="parent-body">
          <SignInPanel
            actorId={view.actorId}
            onActorId={view.setActorId}
            apiMode={view.apiMode}
            onApiMode={view.setApiMode}
            onSignIn={() => void view.signIn()}
            busy={view.screenState === 'loading'}
          />
        </main>
      ) : (
        <>
          <div className="toolbar">
            <button type="button" className="chip" onClick={() => void view.refresh()}>
              Refresh
            </button>
            <button
              type="button"
              className="chip"
              onClick={view.markStale}
              data-testid="mark-stale"
            >
              Demo: mark stale
            </button>
            <button type="button" className="chip" onClick={view.signOut}>
              Sign out
            </button>
            <label className="hint">
              Force UI state:{' '}
              <select
                value={view.forced ?? ''}
                onChange={(e) => {
                  const v = e.target.value as ParentScreenState | '';
                  view.setForced(v === '' ? null : v);
                }}
                aria-label="Force screen state for demo"
                data-testid="force-state"
              >
                <option value="">(auto)</option>
                <option value="normal">normal</option>
                <option value="stale">stale</option>
                <option value="error">error</option>
                <option value="denied">denied</option>
                <option value="offline">offline</option>
                <option value="loading">loading</option>
              </select>
            </label>
            {view.apiMode === 'synthetic' || view.snapshot?.synthetic ? (
              <span className="hint">Data source: SYNTHETIC mock</span>
            ) : (
              <span className="hint">Data source: cloud-api</span>
            )}
          </div>
          <main className={`parent-body ${view.highImpactDisabled ? 'is-muted' : ''}`}>
            <TodayContent
              kind={view.contentKind}
              snapshot={view.snapshot}
              actionsDisabled={view.highImpactDisabled}
              errorDetail={view.error}
              onRetry={() => void view.refresh()}
            />
          </main>
        </>
      )}

      <PrivacyFooter />
    </div>
  );
}
