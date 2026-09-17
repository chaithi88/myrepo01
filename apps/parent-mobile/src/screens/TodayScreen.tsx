import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { defaultConfig, fetchParentToday } from '../api/client';
import type { TodaySnapshot } from '../api/types';
import type { TokenSession, TokenStore } from '../auth/tokenStore';
import { redactBearer } from '../auth/tokenStore';

type Props = {
  tokenStore: TokenStore;
  session: TokenSession;
  deepLinkNote?: string | null;
  onSignOut: () => void;
  onOpenInvitation?: (id: string) => void;
};

/**
 * Today placeholder shell — later wires same guardian APIs as parent-web.
 * Standard/Enhanced shown as school context only (not a parent toggle).
 */
export function TodayScreen({
  tokenStore,
  session,
  deepLinkNote,
  onSignOut,
}: Props) {
  const [snap, setSnap] = useState<TodaySnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const config = defaultConfig({
        actorId: session.bearerToken,
        schoolId: session.schoolId,
      });
      const today = await fetchParentToday(config);
      setSnap(today);
    } catch (e) {
      setError(redactBearer(e instanceof Error ? e.message : String(e)));
      setSnap(null);
    } finally {
      setLoading(false);
    }
  }, [session.bearerToken, session.schoolId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function signOut() {
    await tokenStore.clearSession();
    onSignOut();
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>Today</Text>
        <Pressable onPress={signOut} accessibilityRole="button">
          <Text style={styles.link}>Sign out</Text>
        </Pressable>
      </View>
      <Text style={styles.meta}>
        Session: {session.label} · store={tokenStore.backend}
      </Text>
      {deepLinkNote ? <Text style={styles.deeplink}>{deepLinkNote}</Text> : null}

      {loading ? (
        <ActivityIndicator color="#7DD3FC" style={{ marginTop: 24 }} />
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}

      {snap ? (
        <View style={styles.card}>
          <Text style={styles.school}>{snap.schoolName}</Text>
          <Text style={styles.meta}>
            {snap.schoolDate} · mode: {snap.operatingModeLabel} (school context)
          </Text>
          <Text style={styles.meta}>Guardian: {snap.guardianLabel}</Text>
          <Text
            style={[
              styles.source,
              snap.source === 'synthetic' ? styles.sourceSynthetic : styles.sourceCloud,
            ]}
          >
            {snap.source === 'synthetic' ? 'SYNTHETIC mock / fallback' : 'Live cloud-api'}
          </Text>
          {snap.children.map((c) => (
            <View key={c.studentId} style={styles.child}>
              <Text style={styles.childName}>{c.displayName}</Text>
              <Text style={styles.meta}>
                {c.planLabel} · {c.statusLabel}
              </Text>
            </View>
          ))}
          <Text style={styles.privacy}>{snap.privacyNote}</Text>
        </View>
      ) : null}

      <Pressable style={styles.refresh} onPress={() => void load()}>
        <Text style={styles.refreshText}>Refresh Today</Text>
      </Pressable>
      <Text style={styles.footer}>
        No pickup-bay UI · No Enhanced/G1 claim · No analytics SDK · No real SMS
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 24,
    backgroundColor: '#0B1F33',
    flexGrow: 1,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  title: {
    color: '#F4F7FA',
    fontSize: 28,
    fontWeight: '700',
  },
  link: {
    color: '#7DD3FC',
    fontSize: 15,
  },
  meta: {
    color: '#A8B8C8',
    fontSize: 13,
    marginBottom: 4,
  },
  deeplink: {
    color: '#FDE68A',
    fontSize: 12,
    marginVertical: 8,
  },
  error: {
    color: '#FCA5A5',
    marginVertical: 12,
  },
  card: {
    backgroundColor: '#152A40',
    borderRadius: 12,
    padding: 16,
    marginTop: 16,
    borderWidth: 1,
    borderColor: '#243B53',
  },
  school: {
    color: '#F4F7FA',
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 6,
  },
  source: {
    fontSize: 12,
    fontWeight: '600',
    marginVertical: 8,
  },
  sourceSynthetic: {
    color: '#FBBF24',
  },
  sourceCloud: {
    color: '#4ADE80',
  },
  child: {
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#243B53',
  },
  childName: {
    color: '#F4F7FA',
    fontSize: 16,
    fontWeight: '500',
  },
  privacy: {
    color: '#94A3B8',
    fontSize: 11,
    marginTop: 12,
  },
  refresh: {
    marginTop: 20,
    backgroundColor: '#1D4ED8',
    borderRadius: 10,
    padding: 14,
    alignItems: 'center',
  },
  refreshText: {
    color: '#F4F7FA',
    fontWeight: '600',
  },
  footer: {
    color: '#64748B',
    fontSize: 11,
    marginTop: 20,
    marginBottom: 32,
  },
});
