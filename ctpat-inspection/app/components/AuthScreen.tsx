import React from 'react';
import { StyleSheet, View } from 'react-native';
import Text from './AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import KeyboardAwareScrollView from './KeyboardAwareScrollView';
import Icon from './Icon';
import { COLORS, FONT, RADIUS } from '../models/theme';

export interface AuthNotice {
  kind: 'error' | 'info';
  text: string;
}

interface Props {
  title: string;
  subtitle?: string;
  /** Shown between the title and the form. */
  notice?: AuthNotice | null;
  children: React.ReactNode;
}

/** The frame shared by every signed-out screen: title, a message area, then the form. */
export default function AuthScreen({ title, subtitle, notice, children }: Props) {
  const insets = useSafeAreaInsets();

  return (
    <KeyboardAwareScrollView
      style={styles.container}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 24 }]}
    >
      <View style={styles.column}>
        <View style={styles.logo}>
          <Icon name="truck-check" size={52} color={COLORS.primary} />
        </View>
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}

        {notice ? (
          <View
            style={[styles.notice, notice.kind === 'error' ? styles.errorNotice : styles.infoNotice]}
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
          >
            <Text style={[styles.noticeText, notice.kind === 'error' ? styles.errorText : styles.infoText]}>
              {notice.text}
            </Text>
          </View>
        ) : null}

        {children}
      </View>
    </KeyboardAwareScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  logo: {
    alignSelf: 'center',
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  // flexGrow centres the form on tall screens; on short ones (keyboard open) it scrolls.
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingBottom: 24,
  },
  // A readable column on wide screens such as an unfolded foldable.
  column: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  title: {
    fontSize: FONT.title + 4,
    fontWeight: '800',
    textAlign: 'center',
    color: COLORS.text,
  },
  subtitle: {
    fontSize: FONT.body,
    textAlign: 'center',
    color: COLORS.textMuted,
    marginTop: 8,
  },
  notice: {
    borderWidth: 2,
    borderRadius: RADIUS,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginTop: 20,
  },
  errorNotice: { backgroundColor: COLORS.dangerSoft, borderColor: COLORS.danger },
  infoNotice: { backgroundColor: COLORS.primarySoft, borderColor: COLORS.primary },
  noticeText: { fontSize: FONT.body, fontWeight: '700', textAlign: 'center' },
  errorText: { color: COLORS.danger },
  infoText: { color: COLORS.primaryDark },
});
