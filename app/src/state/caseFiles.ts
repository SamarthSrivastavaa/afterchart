/**
 * The Case files store (v3 §9): results of checks run on this phone, kept on this phone only
 * (MMKV; results only, never the screenshot; nothing leaves the phone). Subscribed to with
 * useCases(). Logic in logic/caseFiles.ts.
 */
import { useSyncExternalStore } from 'react'
import { createMMKV } from 'react-native-mmkv'
import type { CheckResult } from '../api/types'
import { addCase, parseCases } from '../logic/caseFiles'

const store = createMMKV({ id: 'afterchart-cases' })
const KEY = 'cases.v1'
let cache: CheckResult[] | null = null
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

export function cases(): CheckResult[] {
  if (!cache) cache = parseCases(store.getString(KEY))
  return cache
}

export function saveCase(r: CheckResult) {
  cache = addCase(cases(), r)
  store.set(KEY, JSON.stringify(cache))
  notify()
}

export function clearCases() {
  cache = []
  store.remove(KEY)
  notify()
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export const useCases = () => useSyncExternalStore(subscribe, cases)
