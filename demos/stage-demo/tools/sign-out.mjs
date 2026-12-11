// Signs the demo's test person out: Bridge ends the session, and its token goes on the app's revocation list.
import { keptToken, signOut } from './settings.mjs';

await signOut(keptToken());
console.log('Signed out: Bridge ended the session.');
