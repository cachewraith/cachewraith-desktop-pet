interface SpeechBubbleProps {
  text: string | null;
}

/**
 * Pixel speech bubble shown above the pet for a few seconds: notched
 * corners, a stepped tail, and a key change re-triggers the pop-in.
 */
export function SpeechBubble({ text }: SpeechBubbleProps) {
  if (!text) return null;
  return (
    <div className="speech-bubble" role="status" aria-live="polite" key={text}>
      <span className="speech-bubble-text">{text}</span>
      <span className="speech-bubble-tail" aria-hidden="true" />
    </div>
  );
}
