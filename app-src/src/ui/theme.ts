import { StyleSheet } from 'react-native';

export const colors = {
  bg: '#0E1116',
  card: '#171B22',
  text: '#E8ECF1',
  dim: '#9AA4B2',
  line: '#262C36',
  dated: '#3FB68B',
  several: '#E0A63A',
  cant: '#8C96A5',
  accent: '#6EA8FE',
  error: '#E5736B',
};

export const badgeColor = { DATED: colors.dated, 'SEVERAL MOMENTS': colors.several, "CAN'T DATE": colors.cant } as const;

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  pad: { padding: 16, gap: 12 },
  card: { backgroundColor: colors.card, borderRadius: 12, padding: 14, gap: 8 },
  h1: { color: colors.text, fontSize: 22, fontWeight: '700' },
  h2: { color: colors.text, fontSize: 17, fontWeight: '600' },
  body: { color: colors.text, fontSize: 15, lineHeight: 21 },
  dim: { color: colors.dim, fontSize: 13, lineHeight: 18 },
  mono: { color: colors.text, fontSize: 13, fontFamily: 'monospace' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 },
  button: { backgroundColor: colors.accent, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 16, alignItems: 'center' },
  buttonText: { color: '#0B1220', fontSize: 16, fontWeight: '600' },
  link: { color: colors.accent, fontSize: 15 },
});
