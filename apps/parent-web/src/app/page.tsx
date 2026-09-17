'use client';

import type { ParentScreenState } from '@/lib/screenState';
import { ParentHeader } from '@/components/ParentHeader';
import { PrivacyFooter } from '@/components/PrivacyFooter';
import { ScreenStateBanner } from '@/components/ScreenStateBanner';
import { SignInPanel } from '@/components/SignInPanel';
import { TodayContent } from '@/components/TodayContent';
import { useTodayView } from '@/hooks/useTodayView';

export default function ParentTodayPage() {
  const view = useTodayView();
  const showSignIn = !view.signedIn;

  return (
    <div className="app" data-testid="parent-today">
      <ParentHeader
        me={view.me}
        snapshot={view.snapshot}
        schoolId={view.schoolId}
        apiMode={view.resolvedMode}
        onSchoolChange={(id) => {
          view.setSchoolId(id);
          void view.refresh();
        }}
      />

      {view.autoFellBack ? (
        <div className="banner banner--stale" role="status" data-testid="auto-fallback-banner">
          <div>
            <strong>SYNTHETIC mock fallback</strong>
            <div>
              cloud-api not reachable at NEXT_PUBLIC_CLOUD_API_URL — using labeled offline mock.
              Start cloud-api for live Quinn seed data.
            </div>
          </div>
        </div>
      ) : null}

      <ScreenStateBanner
        state={view.screenState}
        detail={view.error}
        onRefresh={() => void view.refresh()}
      />

      {showSignIn ? (
        <main className="parent-body">
          <SignInPanel
            actorId={view.actorId}
            schoolId={view.schoolId}
            onActorSchool={(actorId, schoolId) => {
              view.setActorId(actorId);
              view.setSchoolId(schoolId);
            }}
            apiMode={view.apiMode}
            onApiMode={view.setApiMode}
            onSignIn={() => void view.signIn()}
            busy={view.screenState === 'loading'}
            resolvedMode={view.resolvedMode}
            autoFellBack={view.autoFellBack}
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
            <label className="hint">
              School date:{' '}
              <input
                type="date"
                value={view.schoolDate}
                onChange={(e) => view.setSchoolDate(e.target.value)}
                aria-label="School-local date for Today"
                data-testid="school-date"
              />
            </label>
            <button type="button" className="chip" onClick={() => void view.refresh()}>
              Apply date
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
            <span className="hint">
              Data: {view.snapshot?.dataSource ?? view.resolvedMode}
              {view.snapshot?.synthetic ? ' (labeled mock)' : ''}
            </span>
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
