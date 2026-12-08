/** Props that tie an input to its error message (WCAG 3.3.1). Empty when there is no error. */
export function errorProps(fieldId: string, message: string | undefined) {
  return message ? { "aria-invalid": true as const, "aria-describedby": `${fieldId}-error` } : {};
}

/** The live region is always rendered so a screen reader announces the message when it appears. */
export function FormError({ fieldId, message }: { fieldId: string; message: string | undefined }) {
  return (
    <div aria-live="polite">
      {message ? (
        <p id={`${fieldId}-error`} className="text-sm text-danger">
          {message}
        </p>
      ) : null}
    </div>
  );
}
