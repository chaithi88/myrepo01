import React, { useState } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  ScrollView,
} from 'react-native';
import { DEMO_ACTORS } from '../auth/demoActors';
import type { TokenStore } from '../auth/tokenStore';

type Props = {
  tokenStore: TokenStore;
  onSignedIn: () => void;
};

/**
 * Synthetic sign-in stub — picks a demo guardian and stores actor + school only (SEC-016).
 * Bearer is minted per request; nothing secret is written to SecureStore.
 * No real IdP / SMS / OIDC.
 */
export function SignInScreen({ tokenStore, onSignedIn }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn(actorId: string, schoolId: string) {
    setBusy(true);
    setError(null);
    try {
      await tokenStore.setSession(actorId, schoolId);
      onSignedIn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>RideGuard Parent</Text>
      <Text style={styles.subtitle}>Local demo sign-in (synthetic actors only)</Text>
      <Text style={styles.badge}>
        Token backend: {tokenStore.backend === 'secure-store' ? 'SecureStore' : 'memory (web/tests)'}
      </Text>
      <Text style={styles.note}>
        Stores actor id + school id only (local-demo-signed-synthetic). Bearer is minted
        per request — not persisted (SEC-016). Not production IdP.
      </Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {DEMO_ACTORS.map((actor, idx) => (
        <Pressable
          key={`${actor.id}-${actor.schoolId}-${idx}`}
          style={[styles.card, busy && styles.cardDisabled]}
          disabled={busy}
          onPress={() => signIn(actor.id, actor.schoolId)}
          accessibilityRole="button"
          accessibilityLabel={`Sign in as ${actor.label}`}
        >
          <Text style={styles.cardTitle}>{actor.label}</Text>
          <Text style={styles.cardBody}>{actor.description}</Text>
        </Pressable>
      ))}
      <Text style={styles.footer}>Fictional — synthetic demo data. No pickup-bay. No real SMS.</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 24,
    backgroundColor: '#0B1F33',
    flexGrow: 1,
  },
  title: {
    color: '#F4F7FA',
    fontSize: 28,
    fontWeight: '700',
    marginBottom: 8,
  },
  subtitle: {
    color: '#A8B8C8',
    fontSize: 16,
    marginBottom: 12,
  },
  badge: {
    color: '#7DD3FC',
    fontSize: 13,
    marginBottom: 8,
  },
  note: {
    color: '#94A3B8',
    fontSize: 12,
    marginBottom: 16,
  },
  error: {
    color: '#FCA5A5',
    marginBottom: 12,
  },
  card: {
    backgroundColor: '#152A40',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#243B53',
  },
  cardDisabled: {
    opacity: 0.5,
  },
  cardTitle: {
    color: '#F4F7FA',
    fontSize: 17,
    fontWeight: '600',
    marginBottom: 4,
  },
  cardBody: {
    color: '#A8B8C8',
    fontSize: 13,
  },
  footer: {
    color: '#64748B',
    fontSize: 11,
    marginTop: 16,
    marginBottom: 32,
  },
});
