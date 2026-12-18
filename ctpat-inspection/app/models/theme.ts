import { Platform } from 'react-native';

/**
 * Sizing rules shared by every screen. Change a number here and the whole app follows.
 * All values are in density-independent points, never pixels.
 */

export const SPACING = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/** A window this wide or wider (unfolded foldable, split screen on a tablet) gets the expanded layout. */
export const EXPANDED_MIN_WIDTH = 600;

/** Widest a single-column screen grows before it is centred with empty space either side. */
export const CONTENT_MAX_WIDTH = 640;
/** Widest a screen with two columns grows. */
export const WIDE_CONTENT_MAX_WIDTH = 1040;

/** Smallest comfortable tap area: Apple recommends 44 pt, Android 48 dp. */
export const MIN_TOUCH_TARGET = Platform.OS === 'ios' ? 44 : 48;

/**
 * How far the system's "larger text" setting may enlarge text. Body text can grow to 200%,
 * which is the usual accessibility target. Text in fixed-size chrome (buttons, tabs, headers)
 * stops at 150% so it cannot outgrow the space around it; those labels still wrap.
 */
export const FONT_SCALE_LIMIT = { body: 2, chrome: 1.5 } as const;

/**
 * Colours. Every text/background pair used in the app meets WCAG AA contrast (4.5:1) or better,
 * so it stays readable in sunlight. Never use light grey (#999 and similar) for text.
 */
export const COLORS = {
  primary: '#0B5CD5', // white text on it: 5.9:1
  primaryDark: '#0847A6',
  primarySoft: '#E7F0FD',
  headerText: '#ffffff',
  background: '#F2F4F7',
  surface: '#ffffff',
  text: '#1A1D21',
  textMuted: '#4A5260', // 7.6:1 on white: for hints and secondary text
  border: '#B8BFC9',
  success: '#1E7B34',
  successSoft: '#E8F5EC',
  danger: '#C62828',
  dangerSoft: '#FDECEC',
  warningText: '#6B4600',
  warningSoft: '#FFF4D6',
  warningBorder: '#E0A100',
} as const;

/**
 * Text sizes. The app is used outdoors, often in a hurry, so nothing is smaller than 16.
 * These are starting sizes; the phone's "larger text" setting still enlarges them.
 */
export const FONT = {
  small: 16, // hints, timestamps
  body: 18, // normal text, labels
  input: 20, // what the user types
  button: 20,
  heading: 22, // section headings
  title: 26, // screen titles
  display: 34, // big numbers
} as const;

/** Main buttons are big enough to hit with a gloved thumb. */
export const BUTTON_HEIGHT = 60;
/** Smaller buttons inside cards and lists. Still above the platform minimum. */
export const COMPACT_BUTTON_HEIGHT = 52;
const INPUT_HEIGHT = 58;
export const RADIUS = 12;

/** Every text input looks the same. */
export const INPUT_STYLE = {
  minHeight: INPUT_HEIGHT,
  backgroundColor: COLORS.surface,
  borderWidth: 2,
  borderColor: COLORS.border,
  borderRadius: RADIUS,
  paddingHorizontal: 16,
  paddingVertical: 12,
  fontSize: FONT.input,
  color: COLORS.text,
} as const;
