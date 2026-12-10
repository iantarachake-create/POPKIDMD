'use strict';

// WhatsApp message helpers.
//   sendHtmlView(sock, jid, html, { quoted })   → inline HTML/CSS/JS mini-app in a chat bubble
//
// Read before relying on sendHtmlView:
// - Undocumented and unstable. The primitive is named `FOAHtmlPrimitiveDemoDONOTUSE` in Meta's
//   own protocol — an internal/demo flag. It can change or disappear with any WhatsApp update.
// - Sandboxed, one-way, client-side only. `trusted_sources: []` means the page can't load
//   external resources, and nothing can talk back to the bot. Everything must live in the HTML/JS.
// - Size-limited. Payloads above ~2-3MB tend to silently fail to render. Keep it lean.

const crypto = require('crypto');
const { loadBaileys } = require('./baileys');

/**
 * @param {object} sock   Baileys socket
 * @param {string} jid    chat to send to
 * @param {string} html   full self-contained <html>...</html> document
 * @param {object} [opts]
 * @param {object} [opts.quoted]  raw message to reply to (best effort — omit if it doesn't render)
 */
async function sendHtmlView(sock, jid, html, { quoted } = {}) {
  const B = await loadBaileys();
  const payload = String(html || '').trim();
  if (!payload) throw new Error('sendHtmlView: html is empty');

  const approxBytes = Buffer.byteLength(payload, 'utf8');
  if (approxBytes > 1_500_000) {
    console.warn(
      `[sendHtmlView] payload is ~${(approxBytes / 1024 / 1024).toFixed(2)}MB — ` +
      'WhatsApp tends to silently drop these past ~2-3MB. Trim assets/scripts.'
    );
  }

  const contextInfo = { isForwarded: true, forwardOrigin: 4 };
  if (quoted && quoted.key && quoted.message) {
    contextInfo.stanzaId = quoted.key.id;
    contextInfo.participant = quoted.key.participant || quoted.key.remoteJid;
    contextInfo.quotedMessage = quoted.message;
  }

  const content = {
    botForwardedMessage: {
      message: {
        richResponseMessage: {
          messageType: 1,
          unifiedResponse: {
            data: Buffer.from(
              JSON.stringify({
                __typename: 'GenAIUnifiedResponse',
                response_id: crypto.randomUUID(),
                sections: [
                  {
                    __typename: 'GenAIUnifiedResponseSection',
                    view_model: {
                      __typename: 'GenAISingleLayoutViewModel',
                      primitive: {
                        __typename: 'FOAHtmlPrimitiveDemoDONOTUSE',
                        trusted_sources: [],
                        payload,
                      },
                    },
                  },
                ],
              })
            ).toString('base64'),
          },
          contextInfo,
        },
      },
    },
  };

  const msg = B.generateWAMessageFromContent(jid, content, {});
  return sock.relayMessage(jid, msg.message, { messageId: msg.key.id });
}

module.exports = { sendHtmlView };
