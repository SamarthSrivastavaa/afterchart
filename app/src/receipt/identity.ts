import type { AppIdentity } from '@wallet-ui/react-native-kit'

/**
 * Who the app says it is when it asks a wallet to authorize (Mobile Wallet Adapter).
 * The uri must be an absolute https URI: Phantom rejects custom schemes such as
 * `afterchart://` ("Rejected non-HTTPS identityUri scheme") and the connection fails.
 * It is the app's own hosted backend domain, so the wallet shows a domain we operate.
 * Keep it in step with the backend that serves /.well-known/assetlinks.json (backend/src/assetlinks.ts):
 * wallets verify the identity against that file, so a different domain makes the app unverifiable.
 */
export const APP_IDENTITY = {
  name: 'Afterchart',
  uri: 'https://afterchart-mbz7.onrender.com',
} as const satisfies AppIdentity
