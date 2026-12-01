import { MaterialCommunityIcons } from '@expo/vector-icons';
import React from 'react';

/**
 * The app's icons: Material Design Icons (free, Apache License 2.0), shipped with Expo in
 * @expo/vector-icons. Browse names at https://pictogrammers.com/library/mdi/
 */
export type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

interface Props {
  name: IconName;
  size?: number;
  color: string;
}

/** A decorative icon. Screen readers skip it: the text next to it says what it means. */
export default function Icon({ name, size = 24, color }: Props) {
  return (
    <MaterialCommunityIcons
      name={name}
      size={size}
      color={color}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
    />
  );
}
