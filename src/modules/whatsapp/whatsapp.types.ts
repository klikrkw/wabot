export type WhatsAppStatus = 'idle' | 'connecting' | 'qr' | 'connected' | 'disconnected' | 'logged_out';

export interface WhatsAppRuntimeState {
  sessionId: string;
  status: WhatsAppStatus;
  qr: string | null;
  qrDataUrl: string | null;
  phoneNumber: string | null;
  pushName: string | null;
  connectedAt: string | null;
  lastConnectedAt: string | null;
  lastError: string | null;
}
