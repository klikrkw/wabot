import type { WhatsAppRuntimeState, WhatsAppStatus } from './whatsapp.types.js';

export class WhatsAppStateStore {
  private readonly states = new Map<string, WhatsAppRuntimeState>();

  get(sessionId: string): WhatsAppRuntimeState {
    return this.states.get(sessionId) ?? {
      sessionId,
      status: 'idle',
      qr: null,
      qrDataUrl: null,
      phoneNumber: null,
      pushName: null,
      connectedAt: null,
      lastConnectedAt: null,
      lastError: null,
    };
  }

  set(sessionId: string, patch: Partial<WhatsAppRuntimeState>) {
    const next = { ...this.get(sessionId), ...patch };
    this.states.set(sessionId, next);
    return next;
  }

  status(sessionId: string, status: WhatsAppStatus) {
    return this.set(sessionId, { status });
  }

  clearQR(sessionId: string) {
    return this.set(sessionId, { qr: null, qrDataUrl: null });
  }
}
