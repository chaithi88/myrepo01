/**
 * SIMULATED device registry for edge host.
 */

import type {
  AdapterHealth,
  DeviceAdapter,
  NormalizedObservation,
  ObservationListener,
} from '@rideguard/device-adapters';

export class DeviceRegistry {
  private adapters = new Map<string, DeviceAdapter>();
  private unsubscribers = new Map<string, () => void>();
  readonly simulationMode = true as const;

  register(adapter: DeviceAdapter): void {
    if (this.adapters.has(adapter.deviceId)) {
      throw new Error(`SIMULATED registry: device ${adapter.deviceId} already registered`);
    }
    this.adapters.set(adapter.deviceId, adapter);
  }

  get(deviceId: string): DeviceAdapter | undefined {
    return this.adapters.get(deviceId);
  }

  list(): DeviceAdapter[] {
    return [...this.adapters.values()];
  }

  async connectAll(): Promise<void> {
    for (const adapter of this.adapters.values()) {
      await adapter.connect();
    }
  }

  async disconnectAll(): Promise<void> {
    for (const [, unsub] of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers.clear();
    for (const adapter of this.adapters.values()) {
      await adapter.disconnect();
    }
  }

  /** Subscribe all adapters to a shared observation listener */
  subscribeAll(listener: ObservationListener): () => void {
    for (const adapter of this.adapters.values()) {
      const unsub = adapter.subscribeObservations(listener);
      this.unsubscribers.set(adapter.deviceId, unsub);
    }
    return () => {
      for (const [, unsub] of this.unsubscribers) {
        unsub();
      }
      this.unsubscribers.clear();
    };
  }

  healthSummary(): {
    simulationMode: true;
    devices: AdapterHealth[];
    healthyCount: number;
    offlineCount: number;
  } {
    const devices = this.list().map((a) => a.health());
    return {
      simulationMode: true,
      devices,
      healthyCount: devices.filter((d) => d.status === 'healthy').length,
      offlineCount: devices.filter((d) => d.status === 'offline').length,
    };
  }
}

export type { NormalizedObservation };
