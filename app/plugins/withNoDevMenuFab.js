/**
 * Development builds only: hides expo-dev-menu's floating tools button, which overlapped
 * content on every screen (builder, v3 must-fix). Release builds never include it. The dev menu
 * stays available by shaking the phone or pressing "m" in the Metro terminal.
 */
const { withAndroidManifest, AndroidConfig } = require('expo/config-plugins')

module.exports = function withNoDevMenuFab(config) {
  return withAndroidManifest(config, (c) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults)
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(app, 'EXDevMenuShowFloatingActionButton', 'false')
    return c
  })
}
