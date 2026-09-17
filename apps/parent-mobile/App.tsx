import React, { useCallback, useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView, StyleSheet, Text, View } from 'react-native';
import * as Linking from 'expo-linking';
import {
  createTokenStore,
  type TokenSession,
  type TokenStore,
} from './src/auth/tokenStore';
import { parseParentDeepLink } from './src/linking/deepLink';
import { SignInScreen } from './src/screens/SignInScreen';
import { TodayScreen } from './src/screens/TodayScreen';
import { InvitationScreen } from './src/screens/InvitationScreen';

type Route =
  | { name: 'boot' }
  | { name: 'signin' }
  | { name: 'today'; note?: string | null }
  | { name: 'invitation'; invitationId: string };

export default function App() {
  const [tokenStore, setTokenStore] = useState<TokenStore | null>(null);
  const [session, setSession] = useState<TokenSession | null>(null);
  const [route, setRoute] = useState<Route>({ name: 'boot' });

  const refreshSession = useCallback(async (store: TokenStore) => {
    const s = await store.getSession();
    setSession(s);
    if (s) {
      setRoute((prev) => (prev.name === 'invitation' ? prev : { name: 'today' }));
    } else {
      setRoute({ name: 'signin' });
    }
  }, []);

  const applyDeepLink = useCallback(
    (url: string | null) => {
      if (!url) return;
      const parsed = parseParentDeepLink(url);
      if (!parsed.ok) {
        setRoute({
          name: 'today',
          note: `Deep link rejected: ${parsed.reason}${parsed.detail ? ` (${parsed.detail})` : ''}`,
        });
        return;
      }
      if (parsed.route === 'invitation' && parsed.invitationId) {
        setRoute({ name: 'invitation', invitationId: parsed.invitationId });
        return;
      }
      if (parsed.route === 'signin') {
        setRoute({ name: 'signin' });
        return;
      }
      setRoute({ name: 'today', note: `Opened via deep link: ${parsed.rawPath}` });
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const store = await createTokenStore();
      if (cancelled) return;
      setTokenStore(store);
      await refreshSession(store);
      const initial = await Linking.getInitialURL();
      if (!cancelled && initial) applyDeepLink(initial);
    })();
    const sub = Linking.addEventListener('url', ({ url }) => applyDeepLink(url));
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, [applyDeepLink, refreshSession]);

  if (!tokenStore || route.name === 'boot') {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.boot}>
          <Text style={styles.bootText}>RideGuard Parent…</Text>
        </View>
        <StatusBar style="light" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      {route.name === 'signin' || !session ? (
        <SignInScreen
          tokenStore={tokenStore}
          onSignedIn={() => void refreshSession(tokenStore)}
        />
      ) : route.name === 'invitation' ? (
        <InvitationScreen
          invitationId={route.invitationId}
          onBack={() => setRoute({ name: 'today' })}
        />
      ) : (
        <TodayScreen
          tokenStore={tokenStore}
          session={session}
          deepLinkNote={route.note}
          onSignOut={() => void refreshSession(tokenStore)}
        />
      )}
      <StatusBar style="light" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#0B1F33',
  },
  boot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bootText: {
    color: '#A8B8C8',
  },
});
