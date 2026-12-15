/**
 * Digital Asset Links for /.well-known/assetlinks.json.
 *
 * The app's Mobile Wallet Adapter identity is this backend's https domain. A wallet verifies that
 * identity by checking that the calling app's package and signing certificate are listed here as an
 * `android_app` statement (MWA spec, "Dapp identity verification"); Phantom refuses to connect an
 * app it cannot verify. A signing certificate's SHA-256 is public (it is in every signed APK).
 */

export interface AndroidApp {
  packageName: string;
  /** SHA-256 of the signing certificate: 64 hex digits, with or without colons. */
  sha256: string;
}

/**
 * - com.anonymous.app: the development build used to record the demo, signed with the Android
 *   debug certificate. Remove it once the release APK is the only build in use.
 * - com.afterchart.app: the release build, signed with the release certificate (keytool -list).
 */
export const ANDROID_APPS: readonly AndroidApp[] = [
  { packageName: 'com.anonymous.app', sha256: 'fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c' },
  {
    packageName: 'com.afterchart.app',
    sha256: '96:22:B8:43:03:D2:CF:B4:90:D2:45:51:A2:40:E7:06:DA:6E:9A:CD:22:AE:E1:E0:34:23:0E:8D:BE:E0:52:D5',
  },
];

const RELATIONS = ['delegate_permission/common.handle_all_urls', 'delegate_permission/common.get_login_creds'];
const PACKAGE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;

export function formatFingerprint(sha256: string): string {
  const hex = sha256.replace(/:/g, '').toUpperCase();
  if (!/^[0-9A-F]{64}$/.test(hex)) throw new Error('Not a SHA-256 certificate digest');
  return hex.match(/../g)!.join(':');
}

export function assetLinks(apps: readonly AndroidApp[]) {
  return apps.map((a) => {
    if (!PACKAGE.test(a.packageName)) throw new Error(`Not an Android package name: ${a.packageName}`);
    return {
      relation: [...RELATIONS],
      target: { namespace: 'android_app', package_name: a.packageName, sha256_cert_fingerprints: [formatFingerprint(a.sha256)] },
    };
  });
}
