/**
 * On-device preferences (react-native-mmkv, already in the template). Nothing here leaves the
 * phone. v3: whether the full intro and onboarding were seen.
 */
import { createMMKV } from 'react-native-mmkv'

const store = createMMKV({ id: 'afterchart-prefs' })

export const prefs = {
  introSeen: () => store.getBoolean('intro.seen') === true,
  markIntroSeen: () => store.set('intro.seen', true),
  onboardingSeen: () => store.getBoolean('onboarding.seen') === true,
  markOnboardingSeen: () => store.set('onboarding.seen', true),
  /** Settings → "Show the onboarding again". */
  resetOnboarding: () => store.remove('onboarding.seen'),
  /** Settings → "Replay the intro". */
  resetIntro: () => {
    store.remove('intro.seen')
    store.remove('onboarding.seen')
  },
}
