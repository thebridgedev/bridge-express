// Signs the demo's test person in (DEMO_USER_EMAIL, password from DEMO_USER_PASSWORD_FILE) and keeps their access
// token in a file only this user can read (DEMO_TOKEN_FILE). Prints who signed in, never the token.
import { signIn, TOKEN_FILE } from './settings.mjs';

const person = await signIn();
console.log(`Signed in as ${person.email}${person.workspace ? ` in workspace ${person.workspace}` : ''}.`);
console.log(`Access token kept in ${TOKEN_FILE}`);
