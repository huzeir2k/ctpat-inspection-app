import React, { useEffect, useState } from 'react';
import AuthButton from './AuthButton';

const WAIT_SECONDS = 60;

/**
 * "Resend code", blocked for a minute after each code so a user cannot hammer the email service.
 * It starts blocked: the previous screen has just sent the first code. Call `restart` from
 * `onPress` once a new code was sent.
 */
export default function ResendButton({ onPress }: { onPress: (restart: () => void) => void }) {
  const [secondsLeft, setSecondsLeft] = useState(WAIT_SECONDS);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setTimeout(() => setSecondsLeft((left) => left - 1), 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft]);

  return (
    <AuthButton
      title={secondsLeft > 0 ? `Resend code (${secondsLeft}s)` : 'Resend code'}
      variant="link"
      onPress={() => onPress(() => setSecondsLeft(WAIT_SECONDS))}
      disabled={secondsLeft > 0}
    />
  );
}
