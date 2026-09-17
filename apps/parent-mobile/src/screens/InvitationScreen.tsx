import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';

type Props = {
  invitationId: string;
  onBack: () => void;
};

/** Deep-link target stub — approve/deny remains staff-owned; parent sees status later. */
export function InvitationScreen({ invitationId, onBack }: Props) {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Invitation</Text>
      <Text style={styles.meta}>Validated deep-link target (read-only stub)</Text>
      <Text style={styles.id}>id: {invitationId}</Text>
      <Text style={styles.note}>
        No mutate / no SMS. Staff approve/deny path is out of scope for this shell.
      </Text>
      <Pressable style={styles.btn} onPress={onBack} accessibilityRole="button">
        <Text style={styles.btnText}>Back to Today</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 24,
    backgroundColor: '#0B1F33',
  },
  title: {
    color: '#F4F7FA',
    fontSize: 28,
    fontWeight: '700',
    marginBottom: 8,
  },
  meta: {
    color: '#A8B8C8',
    marginBottom: 12,
  },
  id: {
    color: '#7DD3FC',
    fontFamily: 'monospace',
    marginBottom: 12,
  },
  note: {
    color: '#94A3B8',
    fontSize: 13,
    marginBottom: 24,
  },
  btn: {
    backgroundColor: '#1D4ED8',
    borderRadius: 10,
    padding: 14,
    alignItems: 'center',
  },
  btnText: {
    color: '#F4F7FA',
    fontWeight: '600',
  },
});
