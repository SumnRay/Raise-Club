import { Platform } from 'react-native';

// Общая палитра Raise Club. Используется на всех следующих экранах.
export const theme = {
  colors: {
    background: '#070B0A',
    surface: '#11221B',
    emerald: '#143E2C',
    gold: '#DABB75',
    muted: '#A6C5B2',
    text: '#FFFFFF',
    red: '#B92336',
    line: '#304B39',
    cardFace: '#F5F5EF',
    cardInk: '#151515',
  },
  fonts: {
    display: Platform.OS === 'ios' ? 'Georgia' : 'serif',
  },
  radius: {
    control: 5,
    card: 5,
  },
} as const;
