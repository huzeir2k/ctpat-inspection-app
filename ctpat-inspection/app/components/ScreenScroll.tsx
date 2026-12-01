import React from 'react';
import { ScrollView, ScrollViewProps, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CONTENT_MAX_WIDTH, SPACING } from '../models/theme';

export interface ScreenScrollProps extends ScrollViewProps {
  /** Content stops growing at this width and is centred. */
  maxContentWidth?: number;
}

/**
 * A ScrollView for a whole screen. It keeps content clear of the notch edges and the
 * home bar / gesture bar, and centres it at a readable width on wide windows.
 */
export default function ScreenScroll({
  children,
  contentContainerStyle,
  maxContentWidth = CONTENT_MAX_WIDTH,
  ...scrollViewProps
}: ScreenScrollProps) {
  const insets = useSafeAreaInsets();

  // The screen's own side padding, kept clear of the notch. (Setting paddingLeft/Right to the
  // inset alone would override a screen's paddingHorizontal: React Native lets the more
  // specific property win, which once left every form touching the screen edges.)
  const own = StyleSheet.flatten(contentContainerStyle) ?? {};
  const side = (specific: unknown) =>
    Number(specific ?? own.paddingHorizontal ?? own.padding ?? SPACING.lg) || 0;

  return (
    <ScrollView
      contentContainerStyle={[
        contentContainerStyle,
        {
          paddingLeft: Math.max(insets.left, side(own.paddingLeft)),
          paddingRight: Math.max(insets.right, side(own.paddingRight)),
          paddingBottom: SPACING.xl + insets.bottom,
        },
      ]}
      {...scrollViewProps}
    >
      <View style={{ width: '100%', maxWidth: maxContentWidth, alignSelf: 'center', flexGrow: 1 }}>{children}</View>
    </ScrollView>
  );
}
