// Prints a Bridge-Signature header for a body file, made the way Bridge signs its webhooks: with the app's webhook
// secret (BRIDGE_WEBHOOK_SECRETS), or, with --forged, with a secret Bridge never gave out. Prints the header only:
//   curl … -H "$(node tools/sign-webhook.mjs event.json)" --data-binary @event.json
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { SIGNATURE_HEADER, webhookSignatureHeader } from '@nebulr-group/bridge-express';
import { need } from './settings.mjs';

const [file, flag] = process.argv.slice(2);
if (!file) throw new Error('usage: node tools/sign-webhook.mjs <body file> [--forged]');
const secret = flag === '--forged' ? `whsec_${randomBytes(24).toString('base64url')}` : need('BRIDGE_WEBHOOK_SECRETS').split(',')[0].trim();
console.log(`${SIGNATURE_HEADER}: ${webhookSignatureHeader(secret, readFileSync(file))}`);
