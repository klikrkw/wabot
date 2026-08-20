import type { WAMessage } from "@whiskeysockets/baileys";

export interface ResolvedContact {
  /**
   * JID asli yang diberikan WhatsApp.
   *
   * Contoh:
   * 628123456789@s.whatsapp.net
   * atau
   * 97573637488757@lid
   */
  originalJid: string | null;

  /**
   * LID jika tersedia.
   *
   * Contoh:
   * 97573637488757@lid
   */
  lid: string | null;

  /**
   * Nomor telepon tanpa @s.whatsapp.net.
   *
   * Contoh:
   * 628123456789
   */
  phone: string | null;

  /**
   * Phone JID.
   *
   * Contoh:
   * 628123456789@s.whatsapp.net
   */
  phoneJid: string | null;
}

/**
 * ============================================================
 * Helpers
 * ============================================================
 */

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isLidJid(jid: unknown): jid is string {
  return isString(jid) && jid.endsWith("@lid");
}

function isPhoneJid(jid: unknown): jid is string {
  return isString(jid) && jid.endsWith("@s.whatsapp.net");
}

function phoneFromJid(jid: string | null): string | null {
  if (!jid) {
    return null;
  }

  if (!isPhoneJid(jid)) {
    return null;
  }

  return jid.split("@")[0] ?? null;
}

/**
 * Ambil Phone JID pertama yang valid.
 */
function extractPhoneJid(
  ...jids: Array<string | undefined | null>
): string | null {
  for (const jid of jids) {
    if (isPhoneJid(jid)) {
      return jid;
    }
  }

  return null;
}

/**
 * ============================================================
 * Resolve Contact
 * ============================================================
 *
 * PENTING:
 *
 * Fungsi ini hanya menerima WAMessage.
 *
 * JANGAN lagi memanggil:
 *
 * resolveContactJid(sock, key, message)
 *
 * Cukup:
 *
 * resolveContactJid(message)
 */
export function resolveContactJid(message?: WAMessage | null): ResolvedContact {
  /**
   * ----------------------------------------------------------
   * 1. Message tidak tersedia
   * ----------------------------------------------------------
   */

  if (!message) {
    console.warn("[WhatsApp] resolveContactJid: message undefined");

    return {
      originalJid: null,
      lid: null,
      phone: null,
      phoneJid: null,
    };
  }

  /**
   * ----------------------------------------------------------
   * 2. Key tidak tersedia
   * ----------------------------------------------------------
   */

  const key = message.key;

  if (!key) {
    console.warn("[WhatsApp] resolveContactJid: message.key undefined");

    return {
      originalJid: null,
      lid: null,
      phone: null,
      phoneJid: null,
    };
  }

  /**
   * ----------------------------------------------------------
   * 3. Ambil semua kemungkinan JID
   * ----------------------------------------------------------
   *
   * Personal chat:
   *
   * remoteJid
   *
   * LID:
   *
   * remoteJid
   * remoteJidAlt
   *
   * Group:
   *
   * participant
   * participantAlt
   *
   * Beberapa versi/data Baileys juga dapat menyediakan:
   *
   * senderPn
   * senderLid
   *
   * Kita akses secara aman menggunakan object tambahan.
   */

  const extendedKey = key as typeof key & {
    remoteJidAlt?: string | null;
    participantAlt?: string | null;

    senderLid?: string | null;
    senderPn?: string | null;

    participantLid?: string | null;
    participantPn?: string | null;
  };

  const remoteJid = key.remoteJid ?? null;

  const remoteJidAlt = extendedKey.remoteJidAlt ?? null;

  const participant = key.participant ?? null;

  const participantAlt = extendedKey.participantAlt ?? null;

  const senderLid = extendedKey.senderLid ?? null;

  const senderPn = extendedKey.senderPn ?? null;

  const participantLid = extendedKey.participantLid ?? null;

  const participantPn = extendedKey.participantPn ?? null;

  /**
   * ----------------------------------------------------------
   * 4. Debug
   * ----------------------------------------------------------
   */

  console.debug("[WhatsApp] LID resolver input", {
    remoteJid,
    remoteJidAlt,
    participant,
    participantAlt,
    senderLid,
    senderPn,
    participantLid,
    participantPn,
  });

  /**
   * ----------------------------------------------------------
   * 5. Tentukan JID utama
   * ----------------------------------------------------------
   *
   * Untuk personal chat:
   *
   * remoteJid biasanya sudah cukup.
   *
   * Untuk group:
   *
   * participant adalah pengirim.
   */

  const primaryJid =
    remoteJid ?? participant ?? senderLid ?? participantLid ?? null;

  /**
   * ----------------------------------------------------------
   * 6. Cari Phone JID
   * ----------------------------------------------------------
   */

  const phoneJid = extractPhoneJid(
    remoteJidAlt,
    participantAlt,
    senderPn,
    participantPn,
    isPhoneJid(remoteJid) ? remoteJid : null,
    isPhoneJid(participant) ? participant : null,
  );

  /**
   * ----------------------------------------------------------
   * 7. Normal Phone JID
   * ----------------------------------------------------------
   *
   * Contoh:
   *
   * 628123456789@s.whatsapp.net
   */

  if (isPhoneJid(primaryJid)) {
    return {
      originalJid: primaryJid,

      lid: senderLid ?? participantLid ?? null,

      phone: phoneFromJid(primaryJid),

      phoneJid: primaryJid,
    };
  }

  /**
   * ----------------------------------------------------------
   * 8. LID + Phone mapping
   * ----------------------------------------------------------
   *
   * Contoh:
   *
   * remoteJid:
   * 97573637488757@lid
   *
   * remoteJidAlt:
   * 628123456789@s.whatsapp.net
   */

  if (isLidJid(primaryJid)) {
    const resolvedPhoneJid = phoneJid;

    if (resolvedPhoneJid) {
      console.debug("[WhatsApp] LID resolved", {
        lid: primaryJid,

        phoneJid: resolvedPhoneJid,

        phone: phoneFromJid(resolvedPhoneJid),
      });

      return {
        originalJid: primaryJid,

        lid: primaryJid,

        phone: phoneFromJid(resolvedPhoneJid),

        phoneJid: resolvedPhoneJid,
      };
    }

    /**
     * --------------------------------------------------------
     * 9. LID tanpa mapping
     * --------------------------------------------------------
     */

    console.warn("[WhatsApp] LID tidak memiliki phone mapping", {
      lid: primaryJid,

      remoteJidAlt,

      participant,

      participantAlt,

      senderPn,

      senderLid,
    });

    return {
      originalJid: primaryJid,

      lid: primaryJid,

      phone: null,

      phoneJid: null,
    };
  }

  /**
   * ----------------------------------------------------------
   * 10. Tidak ada primary JID
   * ----------------------------------------------------------
   */

  if (!primaryJid) {
    console.warn("[WhatsApp] JID tidak ditemukan", {
      remoteJid,
      remoteJidAlt,
      participant,
      participantAlt,
    });

    return {
      originalJid: null,

      lid: null,

      phone: phoneFromJid(phoneJid),

      phoneJid,
    };
  }

  /**
   * ----------------------------------------------------------
   * 11. Unknown JID
   * ----------------------------------------------------------
   */

  return {
    originalJid: primaryJid,

    lid: isLidJid(primaryJid) ? primaryJid : null,

    phone: phoneFromJid(phoneJid),

    phoneJid,
  };
}
